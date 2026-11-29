import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Constants from "expo-constants"
import * as Notifications from "expo-notifications"
import { type Href, useRouter } from "expo-router"
import { useEffect, useRef } from "react"
import { AppState, Platform } from "react-native"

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

function urlFrom(data: unknown): Href | null {
  const url = (data as { url?: unknown } | null)?.url
  return typeof url === "string" && url.startsWith("/") ? (url as Href) : null
}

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
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const tokenRef = useRef<string | null | undefined>(undefined)
  const lastSeenRef = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    if (!enabled || offline) return
    let cancelled = false
    void (async () => {
      const token = await obtainPushToken().catch(() => null)
      if (cancelled) return
      tokenRef.current = token
      if (token)
        await client.businessAlerts.registerDevice
          .mutate({
            token,
            platform: Platform.OS === "ios" ? "ios" : "android",
          })
          .catch(() => {
            tokenRef.current = null
          })
    })()
    return () => {
      cancelled = true
    }
  }, [client, enabled, offline])

  useEffect(() => {
    if (!enabled) return
    const open = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data
      const url = urlFrom(data)
      const receiptId = (data as { receiptId?: unknown })?.receiptId
      if (typeof receiptId === "string")
        void client.businessAlerts.markRead
          .mutate({ receiptIds: [receiptId] })
          .then(() =>
            queryClient.invalidateQueries({
              queryKey: trpc.businessAlerts.pathKey(),
            }),
          )
          .catch(() => null)
      if (url) router.push(url)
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
          data: { url: item.url, receiptId: item.id },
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

/** Unread count for the home bell; polls only while the app is open. */
export function useBusinessAlertCount(enabled: boolean) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const query = useQuery(
    trpc.businessAlerts.unreadCount.queryOptions(undefined, {
      enabled: enabled && !offline,
      retry: false,
      refetchInterval: () =>
        AppState.currentState === "active" ? POLL_MS : false,
    }),
  )
  return query.data?.unreadCount ?? 0
}
