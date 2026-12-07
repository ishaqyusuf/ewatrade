import { useAuthContext } from "@/hooks/use-auth"
import { useRouter } from "expo-router"
import { useCallback, useRef, useState } from "react"
import { type GuestAnswers, GuestStartSheet } from "./guest-start-sheet"
import { shopperErrorMessage } from "./shopper-format"
import { type Shop, useOpenShop } from "./use-shopper"

/**
 * Opens a shop from a scan, a link or the install handoff. Signed in: follows
 * and goes. Nobody signed in: the age / terms sheet first, then a guest.
 * Render `sheet` once in the screen.
 */
export function useShopOpener(options: {
  source: "SCAN" | "HANDOFF"
  navigation?: "replace" | "push"
  /** The age sheet was closed without continuing. */
  onCancel?: () => void
}) {
  const router = useRouter()
  const auth = useAuthContext()
  const openShop = useOpenShop()
  const [pendingShop, setPendingShop] = useState<Shop | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const opened = useRef(false)

  const go = useCallback(
    async (shop: Shop, guest?: GuestAnswers) => {
      setBusy(true)
      setError(null)
      try {
        await openShop({
          shop,
          source: options.source,
          guest,
          navigation: options.navigation,
          router: router as never,
        })
        opened.current = true
        setPendingShop(null)
      } catch (cause) {
        setError(shopperErrorMessage(cause, "We couldn’t open this shop."))
        throw cause
      } finally {
        setBusy(false)
      }
    },
    [openShop, options.navigation, options.source, router],
  )

  const open = useCallback(
    async (shop: Shop) => {
      if (auth.isAuthenticated) {
        await go(shop)
        return
      }
      setError(null)
      setPendingShop(shop)
    },
    [auth.isAuthenticated, go],
  )

  const sheet = (
    <GuestStartSheet
      busy={busy}
      error={pendingShop ? error : null}
      onClose={() => {
        if (busy) return
        setPendingShop(null)
        if (!opened.current) options.onCancel?.()
      }}
      onContinue={(answers) => {
        if (pendingShop) void go(pendingShop, answers).catch(() => undefined)
      }}
      open={pendingShop !== null}
      shopName={pendingShop?.business.name ?? "the shop"}
    />
  )

  return { open, busy, error, sheet }
}
