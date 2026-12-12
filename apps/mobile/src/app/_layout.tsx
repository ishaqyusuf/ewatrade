import FontAwesome from "@expo/vector-icons/FontAwesome"
import { ThemeProvider } from "@react-navigation/native"
import * as Sentry from "@sentry/react-native"
import { useFonts } from "expo-font"
import { Stack, useSegments } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { useEffect, useMemo, useState } from "react"
import { useReducedMotion } from "react-native-reanimated"
import "@/styles/global.css"
import { useAppActive } from "@/hooks/use-app-active"
import { AppLockProvider } from "@/hooks/use-app-lock"
import {
  AuthProvider,
  useAuthContext,
  useCreateAuthContext,
} from "@/hooks/use-auth"
import { GestureHandlerRootView } from "react-native-gesture-handler"

import { AppAutoUpdateModal } from "@/components/app-auto-update-modal"
import { AccountAgeStartupGate } from "@/components/mobile/account-age-startup-gate"
import { AppLockGate } from "@/components/mobile/app-lock-gate"
import { FloatingQaButton } from "@/components/mobile/floating-qa-button"
import { QaAuthorizationSheet } from "@/components/mobile/qa-authorization-sheet"
import {
  SharedDocumentProvider,
  canReceiveSharedDocument,
} from "@/components/mobile/shared-document/shared-document-provider"
import { StartupSplashGate } from "@/components/mobile/startup-splash-gate"
import { StoreSubscriptionProvider } from "@/components/mobile/store-subscription-provider"
import { ToastProviderWithViewport } from "@/components/ui/toast"
import { applyThemeOverride, useColorScheme } from "@/hooks/use-color"
import { useOfflineReplay } from "@/hooks/use-offline-replay"
import { OrderVisibilityReconciler } from "@/hooks/use-order-visibility"
import { QaAcceleratorProvider } from "@/hooks/use-qa-accelerator"
import { canAccessAdminTabs } from "@/lib/admin-navigation"
import { isCustomerShellPath } from "@/lib/app-lock-route"
import { canReadBusinessInForeground } from "@/lib/background-query-policy"
import {
  canEditMobileCatalog,
  isInvitedStaffProfile,
  isSalesRepRole,
} from "@/lib/mobile-roles"
import { nativeStackStatusBarStyle } from "@/lib/native-stack-status-bar"
import { nativewindThemeVars } from "@/lib/nativewind-theme-vars"
import { stackTransitions } from "@/lib/screen-transitions"
import { isLocalSessionToken } from "@/lib/session-store"
import { NAV_THEME } from "@/lib/theme"
import { getThemeOverride } from "@/lib/theme-preference"
import { initMobileObservability } from "@/observability/sentry"
import {
  activeBusinessOfflineCommands,
  pendingOfflineCommands,
  useOfflineCommandStore,
} from "@/store/offlineCommandStore"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { TRPCReactProvider, useTRPC } from "@/trpc/client"
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Constants from "expo-constants"
import { StatusBar } from "expo-status-bar"
import { VariableContextProvider } from "nativewind"
import { useRef } from "react"
import { Platform, StyleSheet, View } from "react-native"
import FlashMessage from "react-native-flash-message"
import { KeyboardProvider } from "react-native-keyboard-controller"
import Toast from "react-native-toast-message"

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from "expo-router"

export const unstable_settings = {
  initialRouteName: "index",
}

initMobileObservability()

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync()

function RootLayout() {
  const [themeReady, setThemeReady] = useState(false)
  const [loaded, error] = useFonts({
    DMSans480: require("../../assets/fonts/DMSans480.ttf"),
    DMSans580: require("../../assets/fonts/DMSans580.ttf"),
    DMSans650: require("../../assets/fonts/DMSans650.ttf"),
    DMSans680: require("../../assets/fonts/DMSans680.ttf"),
    SpaceMono: require("../../assets/fonts/SpaceMono-Regular.ttf"),
    ...FontAwesome.font,
  })

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error
  }, [error])

  useEffect(() => {
    let mounted = true
    void getThemeOverride()
      .then(applyThemeOverride)
      .catch(() => applyThemeOverride("system"))
      .finally(() => {
        if (mounted) setThemeReady(true)
      })
    return () => {
      mounted = false
    }
  }, [])

  if (!loaded || !themeReady) {
    return null
  }

  return <RootLayoutNav />
}
const InitialLayout = ({
  startupVisible = false,
}: { startupVisible?: boolean }) => {
  const { colorScheme } = useColorScheme()
  const { isAuthenticated, profile, token } = useAuthContext()
  const navigationTheme =
    colorScheme === "dark" ? NAV_THEME.dark : NAV_THEME.light
  const isInvitedStaff = isInvitedStaffProfile(profile)
  const isSalesRep = isSalesRepRole(profile?.role)
  const canAccessAdmin = canAccessAdminTabs(profile?.role)
  const canEditCatalog = canEditMobileCatalog(profile)
  const canManageTenant =
    profile?.role?.trim().toUpperCase() === "OWNER" ||
    profile?.role?.trim().toUpperCase() === "ADMIN"
  // Native stack presets; Reduce Motion fades pushes instead of sliding.
  const transitions = stackTransitions(Platform.OS, useReducedMotion())
  const modalOptions = { headerShown: false, ...transitions.fullScreenModal }
  const gateOptions = { headerShown: false, ...transitions.gate }

  return (
    <>
      <OfflinePolicyReconciler />
      <OrderVisibilityReconciler />
      <StatusBar
        style={startupVisible || colorScheme === "dark" ? "light" : "dark"}
      />

      <Stack
        screenOptions={{
          ...transitions.push,
          ...nativeStackStatusBarStyle(
            startupVisible || colorScheme === "dark" ? "light" : "dark",
          ),
          headerShadowVisible: false,
          headerStyle: {
            backgroundColor: navigationTheme.colors.background,
          },
          headerTintColor: navigationTheme.colors.text,
          headerTitleStyle: {
            color: navigationTheme.colors.text,
          },
        }}
      >
        <Stack.Screen name="index" options={gateOptions} />
        <Stack.Screen name="(customer)" options={gateOptions} />
        <Stack.Screen name="onboarding" options={gateOptions} />
        <Stack.Screen name="welcome" options={gateOptions} />
        <Stack.Screen name="continue-onboarding" options={gateOptions} />
        <Stack.Screen name="assistant-response" options={gateOptions} />
        <Stack.Screen name="login" options={gateOptions} />
        <Stack.Screen name="sign-up" options={gateOptions} />
        <Stack.Screen name="owner-setup" options={gateOptions} />
        <Stack.Screen name="verify-email" options={gateOptions} />
        <Stack.Screen name="staff-onboarding" options={gateOptions} />
        <Stack.Screen name="shopping-join" options={gateOptions} />
        <Stack.Screen name="shopping-secure" options={gateOptions} />
        {/* Shopper (shop codes H5): guests reach it before any sign-in. */}
        <Stack.Screen name="shop" options={gateOptions} />
        <Stack.Protected
          guard={isAuthenticated && canReceiveSharedDocument(profile)}
        >
          <Stack.Screen name="shared-document" options={modalOptions} />
        </Stack.Protected>
        <Stack.Protected
          guard={isAuthenticated && !isInvitedStaff && canAccessAdmin}
        >
          <Stack.Screen name="(admin-tabs)" options={gateOptions} />

          <Stack.Screen
            name="new-business-onboarding-modal"
            options={modalOptions}
          />

          <Stack.Screen name="reports-modal" options={modalOptions} />
          <Stack.Screen name="payments-received-modal" options={modalOptions} />
          <Stack.Screen name="stock-intake-modal" options={modalOptions} />
          <Stack.Screen name="staff-invite-modal" options={modalOptions} />
          <Stack.Screen name="shopping-access" options={modalOptions} />
          <Stack.Screen name="unit-conversion-modal" options={modalOptions} />
          <Stack.Screen
            name="stock-operation/[operationId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="stock-count/[stockCountId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="stock-transfer/[transferId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="inventory-closeout/[closeoutId]"
            options={modalOptions}
          />
        </Stack.Protected>
        <Stack.Protected guard={isAuthenticated}>
          <Stack.Screen name="no-access" options={gateOptions} />
          <Stack.Screen name="shopping" options={{ headerShown: false }} />
          <Stack.Screen name="account" options={{ headerShown: false }} />
          <Stack.Screen name="account-phone" options={{ headerShown: false }} />
          <Stack.Screen
            name="assistant-whatsapp"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="account-privacy"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="about" options={{ headerShown: false }} />
          <Stack.Screen
            name="account-privacy-delete"
            options={{ headerShown: false }}
          />
        </Stack.Protected>
        <Stack.Protected
          guard={
            isAuthenticated &&
            Boolean(token) &&
            !isLocalSessionToken(token) &&
            !token?.startsWith("qas_")
          }
        >
          <Stack.Screen
            name="assistant-data"
            options={{ headerShown: false }}
          />
        </Stack.Protected>
        <Stack.Protected
          guard={
            isAuthenticated &&
            !isInvitedStaff &&
            (canAccessAdmin || canEditCatalog)
          }
        >
          <Stack.Screen
            name="catalog-item/[catalogItemId]"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="catalog-items-modal" options={modalOptions} />
        </Stack.Protected>
        <Stack.Protected
          guard={isAuthenticated && !isInvitedStaff && canEditCatalog}
        >
          <Stack.Screen
            name="first-product-setup-modal"
            options={modalOptions}
          />
        </Stack.Protected>
        <Stack.Protected
          guard={isAuthenticated && !isInvitedStaff && canManageTenant}
        >
          <Stack.Screen
            name="setup-assistant"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="customer-ledger-modal" options={modalOptions} />
          <Stack.Screen
            name="customer-ledger/[customerId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="customer-ledger-action/[accountId]"
            options={modalOptions}
          />
          <Stack.Screen name="finance-modal" options={modalOptions} />
          <Stack.Screen name="finance-accounts-modal" options={modalOptions} />
          <Stack.Screen
            name="finance-connected-account/[accountId]"
            options={modalOptions}
          />
          <Stack.Screen name="finance-bank-modal" options={modalOptions} />
          <Stack.Screen
            name="finance-bank-details-modal"
            options={modalOptions}
          />
          <Stack.Screen
            name="finance-bank-import-modal"
            options={{ ...modalOptions, gestureEnabled: false }}
          />
          <Stack.Screen
            name="finance-bank/[statementId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="finance-bank-source/[entryId]"
            options={modalOptions}
          />
          <Stack.Screen name="finance-reports-modal" options={modalOptions} />
          <Stack.Screen name="finance-periods-modal" options={modalOptions} />
          <Stack.Screen
            name="finance-report-account/[accountId]"
            options={modalOptions}
          />
          <Stack.Screen name="finance-counts-modal" options={modalOptions} />
          <Stack.Screen name="finance-count/[countId]" options={modalOptions} />
          <Stack.Screen name="shipments-modal" options={modalOptions} />
          <Stack.Screen name="shipment/[shipmentId]" options={modalOptions} />
          <Stack.Screen
            name="finance-account/[accountId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="finance-movement/[entryId]"
            options={modalOptions}
          />
          <Stack.Screen
            name="finance-expense/[billId]"
            options={modalOptions}
          />
          <Stack.Screen name="subscription-modal" options={modalOptions} />
          <Stack.Screen name="domain-management-modal" options={modalOptions} />
          <Stack.Screen name="online-store-modal" options={modalOptions} />
          <Stack.Screen
            name="order-reminder-settings-modal"
            options={modalOptions}
          />
          <Stack.Screen name="receipt-settings-modal" options={modalOptions} />
          <Stack.Screen
            name="return-refund-settings-modal"
            options={modalOptions}
          />
          <Stack.Screen name="change-approvals-modal" options={modalOptions} />
          <Stack.Screen
            name="whatsapp-messages-settings-modal"
            options={modalOptions}
          />
        </Stack.Protected>
        <Stack.Protected
          guard={isAuthenticated && !isInvitedStaff && isSalesRep}
        >
          <Stack.Screen name="sales-rep-home" options={gateOptions} />
          <Stack.Screen name="your-sales" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={isAuthenticated && !isInvitedStaff}>
          <Stack.Screen name="business-switch-modal" options={modalOptions} />
          {/* Owners and admins approve receipts staff sent from chat; the
              screens explain when the signed-in role can't. */}
          <Stack.Screen name="receipt-approvals-modal" options={modalOptions} />
          <Stack.Screen name="receipt-approval/[id]" options={modalOptions} />
          <Stack.Screen name="returnables-modal" options={modalOptions} />
          <Stack.Screen name="returnable-return" options={modalOptions} />
          <Stack.Screen name="order-receipts-modal" options={modalOptions} />
          <Stack.Screen name="payments-to-check-modal" options={modalOptions} />
          <Stack.Screen name="payment-link/[orderId]" options={modalOptions} />
          <Stack.Screen
            name="payment-report/[reportId]"
            options={modalOptions}
          />
          <Stack.Screen name="customer-message-modal" options={modalOptions} />
          <Stack.Screen name="website-requests/index" options={modalOptions} />
          <Stack.Screen name="website-requests/[id]" options={modalOptions} />
          <Stack.Screen name="website-requests/action" options={modalOptions} />
          <Stack.Screen name="product-reviews/index" options={modalOptions} />
          <Stack.Screen name="product-reviews/[id]" options={modalOptions} />
          <Stack.Screen name="product-reviews/action" options={modalOptions} />
          <Stack.Screen name="app-lock-modal" options={modalOptions} />
          <Stack.Screen name="updates" options={{ headerShown: false }} />
          <Stack.Screen name="create-sale-modal" options={modalOptions} />
          <Stack.Screen name="ask-assistant" options={{ headerShown: false }} />
          <Stack.Screen name="staff-activity-modal" options={modalOptions} />
          <Stack.Screen name="business-report-modal" options={modalOptions} />
          <Stack.Screen name="global-search" options={modalOptions} />
          <Stack.Screen
            name="operation-success"
            options={{
              fullScreenGestureEnabled: true,
              gestureEnabled: true,
              headerShown: false,
            }}
          />
          <Stack.Screen name="service-jobs-modal" options={modalOptions} />
          <Stack.Screen name="customer-book-modal" options={modalOptions} />
          <Stack.Screen
            name="order/[orderId]"
            options={{ headerShown: false }}
          />
          <Stack.Screen name="closeout-modal" options={modalOptions} />
          <Stack.Screen name="sync-status-modal" options={modalOptions} />
          <Stack.Screen name="dashboard" options={gateOptions} />
        </Stack.Protected>
        {/* QA tooling routes gate themselves; declaring them here keeps iOS
            from drawing a default header ("login · qa-businesses-modal")
            before the route's own options apply. */}
        <Stack.Screen name="qa-businesses-modal" options={modalOptions} />
        <Stack.Screen name="qa-auth-onboarding-modal" options={modalOptions} />
        <Stack.Screen name="qa-owner-setup-modal" options={gateOptions} />
        <Stack.Screen name="qa-startup-splash-modal" options={gateOptions} />
        <Stack.Screen name="+not-found" />
      </Stack>
      <QaAuthorizationSheet />
      <Toast />
    </>
  )
}

function OfflinePolicyReconciler() {
  const active = useAppActive()
  const customerShell = isCustomerShellPath(useSegments())
  const { isAuthenticated, profile } = useAuthContext()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const commandState = useOfflineCommandStore()
  const isOfflineMode = useOperationalModeStore((state) => state.isOfflineMode)
  const setActiveBusiness = useOperationalModeStore(
    (state) => state.setActiveBusiness,
  )
  const setOfflineAccess = useOperationalModeStore(
    (state) => state.setOfflineAccess,
  )
  const scopedStaff =
    profile?.staffAccessMode === "SCOPED" &&
    !["OWNER", "ADMIN"].includes(profile?.role ?? "")
  const settings = useQuery(
    trpc.offline.settings.queryOptions(undefined, {
      enabled:
        !scopedStaff &&
        !customerShell &&
        canReadBusinessInForeground({
          active,
          authenticated: isAuthenticated,
          businessId: profile?.businessId,
          offline: isOfflineMode,
        }),
      // Preserve permission freshness during active use; no background wake loop.
      refetchInterval: active && !isOfflineMode ? 30_000 : false,
      staleTime: 0,
      refetchIntervalInBackground: false,
      retry: false,
    }),
  )
  const sync = useOfflineReplay()
  // Status lookups only ever read this owner's own partition.
  const ownCommands = activeBusinessOfflineCommands(
    commandState.commands,
    profile?.businessId,
  )
  const ownStatus = (clientCommandId: string) =>
    ownCommands.find(
      (candidate) => candidate.clientCommandId === clientCommandId,
    )?.localStatus
  const pending = pendingOfflineCommands(commandState, profile?.businessId)
  const commandsToSync = pending.filter((command) => {
    if (settings.data?.enabled) return true
    const status = ownStatus(command.clientCommandId)
    return status === "approval" || status === "review"
  })
  const hasRemoteReview = commandsToSync.some((command) => {
    const status = ownStatus(command.clientCommandId)
    return status === "approval" || status === "review"
  })
  const pendingSignature = commandsToSync
    .map(
      (command) =>
        `${command.clientCommandId}:${ownStatus(command.clientCommandId) ?? "pending"}`,
    )
    .join("|")
  // The whole owner lifetime is part of the signature, so identical command
  // ids in another actor/business/Store never suppress that owner's sync.
  const reconciliationSignature = pendingSignature
    ? `${sync.lifetimeKey}|${pendingSignature}${hasRemoteReview ? `:${settings.dataUpdatedAt}` : ""}`
    : ""
  const lastAttemptSignature = useRef("")

  useEffect(() => {
    if (customerShell) return
    setActiveBusiness(profile?.businessId ?? null)
  }, [customerShell, profile?.businessId, setActiveBusiness])

  useEffect(() => {
    if (customerShell) return
    if (!profile?.businessId) return
    if (scopedStaff) {
      setOfflineAccess(profile.businessId, false)
      return
    }
    if (!settings.data) return
    setOfflineAccess(profile.businessId, settings.data.enabled)
  }, [
    customerShell,
    profile?.businessId,
    scopedStaff,
    setOfflineAccess,
    settings.data,
  ])

  useEffect(() => {
    if (
      scopedStaff ||
      customerShell ||
      isOfflineMode ||
      !reconciliationSignature
    ) {
      lastAttemptSignature.current = ""
      return
    }
    if (lastAttemptSignature.current === reconciliationSignature) return
    lastAttemptSignature.current = reconciliationSignature
    const syncIds = new Set(commandsToSync.map((c) => c.clientCommandId))
    // The coordinator captures the batch, runs one sync at a time (a request
    // made meanwhile runs right after) and retires on any lifetime change.
    void sync.request({
      registerFirst: Boolean(settings.data?.enabled),
      include: (id) => syncIds.has(id),
    })
  }, [
    commandsToSync,
    customerShell,
    isOfflineMode,
    reconciliationSignature,
    scopedStaff,
    sync.request,
    settings.data?.enabled,
  ])

  return null
}
function RootLayoutNav() {
  const { colorScheme } = useColorScheme()
  const [hasPresentedStartupSplash, setHasPresentedStartupSplash] =
    useState(false)
  const auth = useCreateAuthContext()
  const navigationTheme =
    colorScheme === "dark" ? NAV_THEME.dark : NAV_THEME.light
  const themeVariables = useMemo(
    () => nativewindThemeVars(colorScheme),
    [colorScheme],
  )

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <VariableContextProvider value={themeVariables}>
          <View className="flex-1 bg-background" testID="ewatrade-react-root">
            <ThemeProvider value={navigationTheme}>
              <AuthProvider value={auth}>
                <TRPCReactProvider>
                  <AccountAgeStartupGate>
                    <StoreSubscriptionProvider>
                      <QaAcceleratorProvider>
                        <AppLockProvider>
                          <ToastProviderWithViewport>
                            <BottomSheetModalProvider>
                              <View
                                className="flex-1"
                                accessibilityElementsHidden={
                                  !hasPresentedStartupSplash
                                }
                                importantForAccessibility={
                                  hasPresentedStartupSplash
                                    ? "auto"
                                    : "no-hide-descendants"
                                }
                                pointerEvents={
                                  hasPresentedStartupSplash ? "auto" : "none"
                                }
                              >
                                <SharedDocumentProvider
                                  ready={hasPresentedStartupSplash}
                                >
                                  <InitialLayout
                                    startupVisible={!hasPresentedStartupSplash}
                                  />
                                </SharedDocumentProvider>
                              </View>
                              {hasPresentedStartupSplash ? (
                                <>
                                  <FlashMessage position="top" />
                                  <AppLockGate />
                                  <AppAutoUpdateModal />
                                  <FloatingQaButton />
                                </>
                              ) : (
                                <View
                                  style={StyleSheet.absoluteFill}
                                  accessibilityViewIsModal
                                >
                                  <StartupSplashGate
                                    onComplete={() =>
                                      setHasPresentedStartupSplash(true)
                                    }
                                  />
                                </View>
                              )}
                            </BottomSheetModalProvider>
                          </ToastProviderWithViewport>
                        </AppLockProvider>
                      </QaAcceleratorProvider>
                    </StoreSubscriptionProvider>
                  </AccountAgeStartupGate>
                </TRPCReactProvider>
              </AuthProvider>
            </ThemeProvider>
          </View>
        </VariableContextProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}

export default Sentry.wrap(RootLayout)
