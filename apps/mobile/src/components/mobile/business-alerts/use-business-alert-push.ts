import { useAuthContext } from "@/hooks/use-auth"
import { getSession, isLocalSessionToken } from "@/lib/session-store"
import { switchMobileBusinessSession } from "@/lib/workspace-feature-availability"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Constants from "expo-constants"
import * as Notifications from "expo-notifications"
import { type Href, useRouter } from "expo-router"
import { useEffect, useRef } from "react"
import { AppState, Platform } from "react-native"
import {
  alertBadgeCount,
  bindPushAlertSession,
  planAlertPushOpen,
} from "./business-alert-push-model"

export const BUSINESS_ALERT_CHANNEL = "business-alerts"
const POLL_MS = 30_000

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

function projectId() {
  const extra = Constants.expoConfig?.extra as
    | { eas?: { projectId?: string } }
    | undefined
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null
}

/**
 * Ask once for permission and return an Expo push token, or null when push
 * is unavailable (permission refused, no Firebase config on Android, no
 * network). Callers fall back to the in-app list and local notices.
 */
async function obtainPushToken(): Promise<string | null> {
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync(BUSINESS_ALERT_CHANNEL, {
      name: "Business alerts",
      description: "Online store requests, replies, payments and stock",
      importance: Notifications.AndroidImportance.HIGH,
    }).catch(() => null)
  let permission = await Notifications.getPermissionsAsync()
  if (!permission.granted && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync()
  if (!permission.granted) return null
  const id = projectId()
  if (!id) return null
  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId: id })
    return token.data
  } catch {
    // Android without google-services.json lands here.
    return null
  }
}

// Cold start can deliver the same tap through the listener and the last
// response; open each notification once.
const openedNotifications = new Set<string>()

/**
 * Registers this device for business alert pushes and opens the request when
 * a notification is tapped. Without a push token it polls while the app is
 * open and shows a local notice for each new alert, so the business still
 * hears about activity on Android builds without Firebase.
 */
export function useBusinessAlertPush(enabled: boolean) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const queryClient = useQueryClient()
  const router = useRouter()
  const auth = useAuthContext()
  const userId = auth.profile?.id ?? null
  const businessId = auth.profile?.businessId ?? null
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const tokenRef = useRef<string | null | undefined>(undefined)
  const lastSeenRef = useRef<string | null | undefined>(undefined)
  const active = useRef({ auth, businessId })
  active.current = { auth, businessId }

  // Registers per signed-in member, so another account on this phone takes
  // the device over. Sign-out unregisters it through the bound session.
  useEffect(() => {
    if (!enabled || offline || !userId) return
    let cancelled = false
    let unbind: (() => void) | undefined
    void (async () => {
      const token = await obtainPushToken().catch(() => null)
      if (cancelled) return
      tokenRef.current = token
      if (!token) return
      await client.businessAlerts.registerDevice
        .mutate({
          token,
          platform: Platform.OS === "ios" ? "ios" : "android",
        })
        .catch(() => {
          tokenRef.current = null
        })
      if (cancelled) return
      unbind = bindPushAlertSession({
        unregister: () =>
          client.businessAlerts.unregisterDevice.mutate({ token }),
        clearBadge: () => Notifications.setBadgeCountAsync(0),
      })
    })()
    return () => {
      cancelled = true
      unbind?.()
    }
  }, [client, enabled, offline, userId])

  useEffect(() => {
    if (!enabled) return
    let switching = false
    const markRead = (receiptId: string) =>
      void client.businessAlerts.markRead
        .mutate({ receiptIds: [receiptId], source: "push" })
        .then(() =>
          queryClient.invalidateQueries({
            queryKey: trpc.businessAlerts.pathKey(),
          }),
        )
        .catch(() => null)

    // Same switch as the Workspaces screen: confirm membership, then apply
    // the business to the session and open the alert inside it.
    const switchThenOpen = async (tenantId: string, url: string | null) => {
      const session = getSession()
      if (
        !session ||
        isLocalSessionToken(session.token) ||
        useOperationalModeStore.getState().isOfflineMode
      )
        return false
      const businesses = await client.tenant.businesses.query()
      const member = businesses.find((business) => business.id === tenantId)
      const current = getSession()
      if (!member?.slug || !member.role || current?.token !== session.token)
        return false
      active.current.auth.applyAuthenticatedSession(
        switchMobileBusinessSession(current, {
          createdAt: "",
          id: member.id,
          name: member.name,
          slug: member.slug,
          role: member.role,
          country: member.countryCode ?? undefined,
          currency: member.currencyCode,
          type: "Business",
        }),
        url ?? "/business-alerts",
      )
      return true
    }

    const open = (response: Notifications.NotificationResponse) => {
      const request = response.notification.request
      if (openedNotifications.has(request.identifier)) return
      openedNotifications.add(request.identifier)
      const plan = planAlertPushOpen(
        request.content.data,
        active.current.businessId,
      )
      if (!plan) return
      if (!plan.switchTo) {
        if (plan.receiptId) markRead(plan.receiptId)
        if (plan.url) router.push(plan.url as Href)
        return
      }
      if (switching) return
      switching = true
      void switchThenOpen(plan.switchTo, plan.url)
        .then((switched) => {
          // The session now carries the alert's business, so the read lands
          // there. Without access to it, stay put rather than open it here.
          if (switched && plan.receiptId) markRead(plan.receiptId)
        })
        .catch(() => null)
        .finally(() => {
          switching = false
        })
    }
    const tapped = Notifications.addNotificationResponseReceivedListener(open)
    const received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({
        queryKey: trpc.businessAlerts.pathKey(),
      })
    })
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) {
        open(response)
        void Notifications.clearLastNotificationResponseAsync?.()
      }
    })
    return () => {
      tapped.remove()
      received.remove()
    }
  }, [client, enabled, queryClient, router, trpc])

  // App icon badge follows the active business's unread count.
  const unread = useBusinessAlertCountQuery(enabled).data?.unreadCount
  useEffect(() => {
    const badge = alertBadgeCount(enabled, unread)
    if (badge === null) return
    void Notifications.setBadgeCountAsync(badge).catch(() => null)
  }, [enabled, unread])

  // Local fallback while the app is open and there is no push token.
  const latest = useQuery(
    trpc.businessAlerts.list.queryOptions(
      { limit: 5 },
      {
        enabled: enabled && !offline,
        retry: false,
        refetchInterval: () =>
          AppState.currentState === "active" ? POLL_MS : false,
      },
    ),
  )
  useEffect(() => {
    const items = latest.data?.items
    if (!items) return
    const newest = items[0]?.id ?? null
    const previous = lastSeenRef.current
    lastSeenRef.current = newest
    if (previous === undefined || tokenRef.current) return
    const fresh: typeof items = []
    for (const item of items) {
      if (item.id === previous) break
      if (!item.read) fresh.push(item)
    }
    for (const item of fresh.reverse())
      void Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          data: {
            url: item.url,
            receiptId: item.id,
            tenantId: active.current.businessId,
          },
        },
        trigger:
          Platform.OS === "android"
            ? { channelId: BUSINESS_ALERT_CHANNEL }
            : null,
      }).catch(() => null)
  }, [latest.data])
}

const ALERT_ROLES = new Set(["OWNER", "ADMIN", "MANAGER"])

/** Owners, admins and managers receive storefront and stock alerts. */
export function receivesBusinessAlerts(role: string | null | undefined) {
  return ALERT_ROLES.has((role ?? "").toUpperCase())
}

function useBusinessAlertCountQuery(enabled: boolean) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  return useQuery(
    trpc.businessAlerts.unreadCount.queryOptions(undefined, {
      enabled: enabled && !offline,
      retry: false,
      refetchInterval: () =>
        AppState.currentState === "active" ? POLL_MS : false,
    }),
  )
}

/** Unread count for the home bell; polls only while the app is open. */
export function useBusinessAlertCount(enabled: boolean) {
  return useBusinessAlertCountQuery(enabled).data?.unreadCount ?? 0
}
