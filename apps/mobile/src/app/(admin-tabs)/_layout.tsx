import {
  AdminCreateActionSheet,
  AdminTabBar,
  AdminTabsProvider,
} from "@/components/mobile/admin-tabs"
import {
  receivesBusinessAlerts,
  useBusinessAlertPush,
} from "@/components/mobile/business-alerts/use-business-alert-push"
import { useModal } from "@/components/ui/modal"
import { useAuthContext } from "@/hooks/use-auth"
import {
  getAdminCatalogTabLabel,
  getAdminTabDefinitions,
} from "@/lib/admin-navigation"
import { tabTransitions } from "@/lib/screen-transitions"
import { mergeMobileWorkspaceFeatureAvailability } from "@/lib/workspace-feature-availability"
import {
  activeBusinessOfflineCommands,
  getOfflineProvisionalProjection,
  useOfflineCommandStore,
} from "@/store/offlineCommandStore"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { Tabs } from "expo-router"
import { useMemo, useState } from "react"
import { useReducedMotion } from "react-native-reanimated"

export default function AdminTabsLayout() {
  const createModal = useModal()
  const [isDockHidden, setDockHidden] = useState(false)
  const reduceMotion = useReducedMotion()
  const trpc = useTRPC()
  const { profile } = useAuthContext()
  useBusinessAlertPush(receivesBusinessAlerts(profile?.role))
  const isOffline = useOperationalModeStore((state) => state.isOfflineMode)
  const allCommands = useOfflineCommandStore((state) => state.commands)
  const commands = activeBusinessOfflineCommands(
    allCommands,
    profile?.businessId,
  )
  const provisional = getOfflineProvisionalProjection(commands)
  const availabilityQuery = useQuery(
    trpc.tenant.featureAvailability.queryOptions(undefined, {
      enabled: !isOffline,
      retry: false,
    }),
  )
  const availability = mergeMobileWorkspaceFeatureAvailability(
    availabilityQuery.data,
    provisional,
  )
  const catalogLabel = getAdminCatalogTabLabel(availability)
  const definitions = getAdminTabDefinitions(catalogLabel)
  const provisionalOrders = useMemo(
    () =>
      commands.flatMap((command) =>
        (command.localStatus === "pending" ||
          command.localStatus === "approval") &&
        command.payload.kind === "commercial_order"
          ? [
              {
                clientCommandId: command.clientCommandId,
                createdAtClient: new Date(
                  command.createdAtClient as string | Date,
                ),
                customerName: command.payload.customerName,
                customerPhone: command.payload.customerPhone,
                lineCount: command.payload.lines.length,
                displayTotal: command.displayTotal,
              },
            ]
          : [],
      ),
    [commands],
  )
  const contextValue = useMemo(
    () => ({
      availability,
      availabilityResolved: availabilityQuery.isSuccess,
      availabilityPending: availabilityQuery.isPending,
      isDockHidden,
      isOffline,
      openCreate: createModal.present,
      provisionalOrders,
      setDockHidden,
      syncAlertCount: commands.filter((command) =>
        ["approval", "blocked", "pending", "review"].includes(
          command.localStatus,
        ),
      ).length,
    }),
    [
      availability,
      availabilityQuery.isSuccess,
      availabilityQuery.isPending,
      commands,
      createModal.present,
      isDockHidden,
      isOffline,
      provisionalOrders,
    ],
  )

  return (
    <AdminTabsProvider value={contextValue}>
      <Tabs
        backBehavior="initialRoute"
        initialRouteName="admin-home"
        screenOptions={({ navigation }) => ({
          headerShown: false,
          ...tabTransitions(reduceMotion, navigation.isFocused()),
        })}
        tabBar={(props) => (
          <AdminTabBar
            {...props}
            definitions={definitions}
            isHidden={isDockHidden}
            onCreate={createModal.present}
          />
        )}
      >
        <Tabs.Screen name="admin-home" options={{ title: "Home" }} />
        <Tabs.Screen name="orders" options={{ title: "Orders" }} />
        <Tabs.Screen name="catalog" options={{ title: catalogLabel }} />
        <Tabs.Screen name="more" options={{ title: "More" }} />
      </Tabs>
      <AdminCreateActionSheet
        availability={availability}
        isOffline={isOffline}
        modal={createModal}
      />
    </AdminTabsProvider>
  )
}
