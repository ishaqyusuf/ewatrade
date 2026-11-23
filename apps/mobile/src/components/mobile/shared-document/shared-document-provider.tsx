import { useAppLockContext } from "@/hooks/use-app-lock"
import { useAuthContext } from "@/hooks/use-auth"
import { isCustomerShellPath } from "@/lib/app-lock-route"
import {
  canEditMobileCatalog,
  canManageMobileOperations,
  isInvitedStaffProfile,
  isSalesRepRole,
} from "@/lib/mobile-roles"
import { getSession } from "@/lib/session-store"
import {
  type SharedDocument,
  sharedDocumentNative,
} from "@/lib/shared-document"
import {
  type Href,
  useRootNavigationState,
  useRouter,
  useSegments,
} from "expo-router"
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"
import { AppState } from "react-native"

type Profile = ReturnType<typeof useAuthContext>["profile"]
type Routes = { routes: readonly { name: string; state?: Routes }[] }

function containsDocumentRoute(state?: Routes): boolean {
  return (
    state?.routes.some(
      (route) =>
        route.name === "shared-document" || containsDocumentRoute(route.state),
    ) ?? false
  )
}

export function canReceiveSharedDocument(profile: Profile) {
  return (
    Boolean(profile?.businessId && profile.storeId) &&
    !isInvitedStaffProfile(profile) &&
    (profile?.status === undefined || profile.status === "ACTIVE") &&
    (canManageMobileOperations(profile?.role) ||
      isSalesRepRole(profile?.role) ||
      canEditMobileCatalog(profile))
  )
}

type ActiveDocument = {
  document: SharedDocument
  actorId: string
}
type ShareContext = {
  current: SharedDocument | null
  discard(id: string): void
}
const DocumentContext = createContext<ShareContext>({
  current: null,
  discard: () => {},
})

export function useSharedDocument() {
  return useContext(DocumentContext)
}

export function SharedDocumentProvider({
  children,
  ready,
}: { children: ReactNode; ready: boolean }) {
  const { isAuthenticated, profile } = useAuthContext()
  const lock = useAppLockContext()
  const root = useRootNavigationState()
  const navigationReady = Boolean(root?.key)
  const segments = useSegments()
  const router = useRouter()
  const [active, setActive] = useState<ActiveDocument | null>(null)
  const current = useRef<ActiveDocument | null>(null)
  const inFlight = useRef(false)
  const opened = useRef<string | null>(null)
  const visited = useRef(false)
  const hasDocumentRoute =
    segments[0] === "shared-document" || containsDocumentRoute(root)
  const allowed =
    ready &&
    navigationReady &&
    isAuthenticated &&
    canReceiveSharedDocument(profile)
  const hasMerchantRoute =
    segments.length > 0 &&
    !isCustomerShellPath(segments) &&
    ![
      "login",
      "sign-up",
      "owner-setup",
      "staff-onboarding",
      "onboarding",
      "continue-onboarding",
      "verify-email",
      "shared-document",
    ].includes(segments[0])
  const canClaim =
    allowed && lock.isHydrated && !lock.isLocked && hasMerchantRoute
  const latest = useRef({ canClaim, profile })
  latest.current = { canClaim, profile }

  const discard = useCallback((id: string) => {
    if (current.current?.document.id !== id) return
    current.current = null
    opened.current = null
    visited.current = false
    setActive(null)
    void sharedDocumentNative?.discard(id).catch(() => {})
  }, [])

  useEffect(() => {
    if (active && (!isAuthenticated || profile?.id !== active.actorId))
      discard(active.document.id)
  }, [active, isAuthenticated, profile?.id, discard])

  useEffect(() => {
    if (!active) return
    const id = active.document.id
    if (hasDocumentRoute) {
      visited.current = true
    } else if (visited.current) {
      discard(id)
    } else if (canClaim && opened.current !== id) {
      opened.current = id
      router.push({ pathname: "/shared-document", params: { id } } as Href)
    }
  }, [active, hasDocumentRoute, canClaim, discard, router])

  const openNext = useCallback(async () => {
    const native = sharedDocumentNative
    const actorId = latest.current.profile?.id
    if (
      !native ||
      !actorId ||
      !latest.current.canClaim ||
      current.current ||
      inFlight.current ||
      AppState.currentState !== "active"
    )
      return
    inFlight.current = true
    try {
      const document = await native.claimNext()
      if (!document) return
      if (
        latest.current.profile?.id !== actorId ||
        getSession()?.profile.id !== actorId
      ) {
        await native.discard(document.id)
        return
      }
      const next = { document, actorId }
      current.current = next
      setActive(next)
    } catch {
      // The native inbox remains available for a later foreground pass.
    } finally {
      inFlight.current = false
    }
  }, [])

  useEffect(() => {
    if (!canClaim || active || !sharedDocumentNative) return
    // Let a just-unlocked or just-opened route commit before pushing the preview.
    let timer: ReturnType<typeof setTimeout>
    const wake = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void openNext(), 220)
    }
    wake()
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") wake()
    })
    const incoming = sharedDocumentNative.addListener("onSharedDocument", wake)
    return () => {
      clearTimeout(timer)
      foreground.remove()
      incoming.remove()
    }
  }, [active, canClaim, openNext])

  return (
    <DocumentContext.Provider
      value={{
        current:
          allowed && profile?.id === active?.actorId
            ? (active?.document ?? null)
            : null,
        discard,
      }}
    >
      {children}
    </DocumentContext.Provider>
  )
}
