import { ActionButton } from "@/components/mobile/action-button"
import { EmptyState } from "@/components/mobile/empty-state"
import { SectionHeader } from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBadge } from "@/components/mobile/status-badge"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Input } from "@/components/ui/input-2"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { StepTransition } from "@/components/ui/step-transition"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useBusinessStore } from "@/store/businessStore"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { RefreshControl } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { SettingsScreen } from "../settings-screen"
import {
  DOMAIN_CONNECTION_LABEL,
  DOMAIN_MANAGEMENT_COPY,
  DOMAIN_PAYMENT_LABEL,
  DOMAIN_REGISTRATION_LABEL,
  type DomainManagementStep,
  domainDisconnectMessage,
  resolveDomainBusinessId,
  shouldLoadDomainList,
  shouldLoadDomainOrder,
} from "./domain-management-presentation"

/** Step order for the shared step motion: drill-ins move forward. */
const DOMAIN_STEPS: readonly DomainManagementStep[] = [
  "list",
  "details",
  "progress",
  "connect",
  "verify",
]

export function DomainManagementContent({
  initialOrderId = null,
}: {
  initialOrderId?: string | null
}) {
  const offline = useOperationalModeStore((s) => s.isOfflineMode)
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const auth = useAuthContext()
  const activeBusinessId = useBusinessStore((state) => state.activeBusinessId)
  const domainBusinessId = resolveDomainBusinessId(
    activeBusinessId,
    auth.profile?.businessId,
  )
  const [step, setStep] = useState<DomainManagementStep>(
    initialOrderId ? "progress" : "list",
  )
  const [domain, setDomain] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [orderId, setOrderId] = useState<string | null>(initialOrderId)
  const [selectedConnectionId, setSelectedConnectionId] = useState<
    string | null
  >(null)
  const [verification, setVerification] = useState<{
    connectionId: string
    name: string | null
    value: string | null
  } | null>(null)
  const domains = useQuery(
    trpc.domains.list.queryOptions(
      {},
      {
        enabled: !offline && shouldLoadDomainList(domainBusinessId),
        retry: false,
      },
    ),
  )
  const order = useQuery({
    ...trpc.domains.order.queryOptions({ orderId: orderId ?? "" }),
    enabled: !offline && shouldLoadDomainOrder(domainBusinessId, step, orderId),
    refetchInterval: (query) => {
      const current = query.state.data
      if (
        !current ||
        current.paymentStatus === "CREATED" ||
        current.paymentStatus === "FAILED" ||
        current.registrationStatus === "REGISTERED" ||
        current?.paymentStatus === "REFUNDED"
      ) {
        return false
      }
      return current?.registrationStatus === "UNCERTAIN" ? 30_000 : 5_000
    },
  })
  const connect = useMutation(
    trpc.domains.connectExternal.mutationOptions({
      onError: (mutationError) => setError(mutationError.message),
      onSuccess: (result) => {
        setVerification({
          connectionId: result.id,
          name: result.verification.name,
          value: result.verification.value,
        })
        setStep("verify")
      },
    }),
  )
  const verify = useMutation(
    trpc.domains.verifyConnection.mutationOptions({
      onError: (mutationError) => setError(mutationError.message),
      onSuccess: async () => {
        await queryClient.invalidateQueries(trpc.domains.list.queryFilter())
        setStep("list")
      },
    }),
  )
  const disconnectSheet = useModal()
  const disconnect = useMutation(
    trpc.domains.disconnect.mutationOptions({
      onError: (mutationError) => {
        disconnectSheet.dismiss()
        setError(mutationError.message)
      },
      onSuccess: async () => {
        disconnectSheet.dismiss()
        await queryClient.invalidateQueries(trpc.domains.list.queryFilter())
      },
    }),
  )
  const selectedConnection =
    domains.data?.find((item) => item.id === selectedConnectionId) ?? null
  const registrationComplete = order.data?.registrationStatus === "REGISTERED"
  const registrationFailed = order.data?.registrationStatus === "FAILED"
  const registrationUncertain = order.data?.registrationStatus === "UNCERTAIN"

  function reset() {
    setDomain("")
    setError(null)
    setOrderId(null)
    setSelectedConnectionId(null)
    setVerification(null)
    setStep("list")
  }

  if (offline)
    return (
      <View className="px-[18px]">
        <SettingsScreen
          title="Domain status unavailable"
          sub="Reconnect to load or change your website address."
        />
      </View>
    )
  if (!domainBusinessId) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <StatusBanner
          icon="Globe"
          message="Select a business before managing its storefront domain."
          title="No active business"
          tone="muted"
        />
      </View>
    )
  }

  return (
    <KeyboardAwareScrollView
      bottomOffset={140}
      className="flex-1"
      contentContainerStyle={{
        gap: 16,
        paddingBottom: 128,
        paddingHorizontal: 18,
      }}
      disableScrollOnKeyboardHide
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        step === "list" ? (
          <RefreshControl
            onRefresh={() => void domains.refetch()}
            refreshing={domains.isRefetching}
          />
        ) : undefined
      }
      showsVerticalScrollIndicator={false}
    >
      {error ? (
        <StatusBanner
          title="Domain change not completed"
          message={error}
          tone="destructive"
        />
      ) : null}
      {step !== "list" ? (
        <Pressable
          accessibilityRole="button"
          className="self-start py-2"
          haptic
          onPress={reset}
        >
          <Text className="text-sm font-bold text-primary">All domains</Text>
        </Pressable>
      ) : null}

      <StepTransition order={DOMAIN_STEPS} step={step} style={{ gap: 16 }}>
        {step === "list" ? (
          <>
            <SettingsScreen
              label="Your store address"
              pill={
                domains.data?.some((domain) => domain.status === "ACTIVE")
                  ? { label: "Active", tone: "synced" }
                  : undefined
              }
              title={
                domains.isError
                  ? "Domain status unavailable"
                  : (domains.data?.find((domain) => domain.status === "ACTIVE")
                      ?.hostname ?? "Your free address is included")
              }
              sub={
                domains.isError
                  ? "Reconnect and try again to see the current status."
                  : domains.data?.some((domain) => domain.status === "ACTIVE")
                    ? "Your custom domain is live."
                    : "Connect a custom domain when you’re ready."
              }
              loading={domains.isPending}
            />
            <View>
              <SectionHeader title="Storefront address" />
              <View className="flex-row items-center gap-4 rounded-[20px] bg-card p-4">
                <View className="min-w-0 flex-1 gap-1">
                  <Text className="text-lg font-extrabold text-foreground">
                    {DOMAIN_MANAGEMENT_COPY.includedAddressTitle}
                  </Text>
                  <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
                    {DOMAIN_MANAGEMENT_COPY.includedAddressMessage}
                  </Text>
                </View>
                <StatusBadge label="Included" tone="primary" />
              </View>
            </View>

            <View>
              <SectionHeader title="Custom domain" />

              {domains.isPending ? (
                <ListSkeleton
                  count={2}
                  label="Loading domains"
                  variant="ledger"
                />
              ) : domains.isError ? (
                <StatusBanner
                  actionLabel="Try again"
                  icon="Globe"
                  message="We could not load your domains. Your Storefront is unchanged."
                  onActionPress={() => void domains.refetch()}
                  title="Domains unavailable"
                  tone="destructive"
                />
              ) : domains.data?.length ? (
                domains.data.map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    className="min-h-16 flex-row items-center gap-3 rounded-[20px] bg-card px-4 py-4"
                    haptic
                    key={item.id}
                    onPress={() => {
                      setSelectedConnectionId(item.id)
                      setStep("details")
                    }}
                  >
                    <View className="min-w-0 flex-1 gap-1">
                      <Text
                        className="font-extrabold text-foreground"
                        numberOfLines={1}
                      >
                        {item.hostname}
                      </Text>
                      <Text className="text-sm text-muted-foreground">
                        {item.provider.toLowerCase()} · {item.store.name}
                      </Text>
                    </View>
                    <StatusBadge
                      label={
                        DOMAIN_CONNECTION_LABEL[item.status] ?? "Connecting"
                      }
                      tone={item.status === "ACTIVE" ? "primary" : "muted"}
                    />
                  </Pressable>
                ))
              ) : (
                <EmptyState
                  className="border-y border-border px-0 py-6"
                  icon="Globe"
                  message={DOMAIN_MANAGEMENT_COPY.emptyMessage}
                  title={DOMAIN_MANAGEMENT_COPY.emptyTitle}
                  variant="flat"
                >
                  <View className="w-full gap-3">
                    <ActionButton
                      onPress={() => setStep("connect")}
                      trailingIcon="ArrowRight"
                    >
                      {DOMAIN_MANAGEMENT_COPY.connectAction}
                    </ActionButton>
                  </View>
                </EmptyState>
              )}

              {domains.data?.length ? (
                <View className="gap-3 pt-3">
                  <ActionButton
                    onPress={() => setStep("connect")}
                    trailingIcon="ArrowRight"
                  >
                    {DOMAIN_MANAGEMENT_COPY.connectAction}
                  </ActionButton>
                </View>
              ) : null}
            </View>
          </>
        ) : null}

        {step === "details" && selectedConnection ? (
          <View className="gap-5">
            <View className="gap-1 border-b border-border pb-5">
              <Text className="text-sm text-muted-foreground">Domain</Text>
              <Text className="text-2xl font-extrabold text-foreground">
                {selectedConnection.hostname}
              </Text>
              <Text className="text-sm text-muted-foreground">
                {selectedConnection.provider.toLowerCase()} ·{" "}
                {DOMAIN_CONNECTION_LABEL[selectedConnection.status] ??
                  "Connecting"}
              </Text>
            </View>
            {selectedConnection.status !== "ACTIVE" &&
            selectedConnection.verification.name &&
            selectedConnection.verification.value ? (
              <View className="gap-4 border-b border-border pb-5">
                <Text className="font-bold text-foreground">
                  Add this {selectedConnection.verification.type ?? "TXT"}{" "}
                  record at your DNS provider
                </Text>
                <View className="gap-1">
                  <Text className="text-sm text-muted-foreground">Name</Text>
                  <Text selectable className="font-mono text-foreground">
                    {selectedConnection.verification.name}
                  </Text>
                </View>
                <View className="gap-1">
                  <Text className="text-sm text-muted-foreground">Value</Text>
                  <Text selectable className="font-mono text-foreground">
                    {selectedConnection.verification.value}
                  </Text>
                </View>
                <ActionButton
                  onPress={() =>
                    Clipboard.setStringAsync(
                      `${selectedConnection.verification.name}\n${selectedConnection.verification.value}`,
                    )
                  }
                  variant="outline"
                >
                  Copy DNS record
                </ActionButton>
              </View>
            ) : null}
            <ActionButton
              onPress={() =>
                Clipboard.setStringAsync(
                  `https://${selectedConnection.hostname}`,
                )
              }
              variant="outline"
            >
              Copy storefront URL
            </ActionButton>
            {selectedConnection.status !== "ACTIVE" ? (
              <ActionButton
                isLoading={verify.isPending}
                loadingLabel={
                  selectedConnection.status === "DISCONNECTED"
                    ? "Connecting"
                    : "Checking"
                }
                onPress={() =>
                  verify.mutate({ connectionId: selectedConnection.id })
                }
              >
                {selectedConnection.status === "DISCONNECTED"
                  ? "Connect again"
                  : "Check connection"}
              </ActionButton>
            ) : null}
            {selectedConnection.status !== "DISCONNECTED" ? (
              <ActionButton
                onPress={() => {
                  setError(null)
                  disconnectSheet.present()
                }}
                variant="ghost"
              >
                Disconnect
              </ActionButton>
            ) : null}
          </View>
        ) : null}

        {step === "connect" ? (
          <View className="gap-5">
            <View className="gap-1">
              <Text className="text-lg font-extrabold text-foreground">
                Connect an existing domain
              </Text>
              <Text className="text-sm [-rn-line-height:22] text-muted-foreground">
                Your current registrar stays in control. We verify ownership
                before changing hosting.
              </Text>
            </View>
            <Input
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={setDomain}
              placeholder="yourbusiness.com"
              value={domain}
            />
            {error ? (
              <Text className="text-sm text-destructive">{error}</Text>
            ) : null}
            <ActionButton
              disabled={!domain.trim()}
              isLoading={connect.isPending}
              loadingLabel="Preparing"
              onPress={() =>
                connect.mutate({
                  domain,
                  storeId: domainBusinessId,
                })
              }
            >
              Continue
            </ActionButton>
          </View>
        ) : null}

        {step === "verify" && verification ? (
          <View className="gap-5">
            <StatusBanner
              icon="Globe"
              message="Add this TXT record at your DNS provider. It does not interrupt your current website."
              title="Verify ownership"
              tone="primary"
            />
            <Pressable
              accessibilityRole="button"
              className="gap-2 border-y border-border py-5"
              haptic
              onPress={() =>
                void Clipboard.setStringAsync(verification.name ?? "")
              }
            >
              <Text className="text-xs font-bold uppercase text-muted-foreground">
                Name · tap to copy
              </Text>
              <Text className="font-mono text-sm text-foreground">
                {verification.name}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              className="gap-2 border-b border-border pb-5"
              haptic
              onPress={() =>
                void Clipboard.setStringAsync(verification.value ?? "")
              }
            >
              <Text className="text-xs font-bold uppercase text-muted-foreground">
                Value · tap to copy
              </Text>
              <Text className="font-mono text-sm text-foreground">
                {verification.value}
              </Text>
            </Pressable>
            {error ? (
              <Text className="text-sm text-destructive">{error}</Text>
            ) : null}
            <ActionButton
              isLoading={verify.isPending}
              loadingLabel="Checking DNS"
              onPress={() =>
                verify.mutate({ connectionId: verification.connectionId })
              }
            >
              I added the record
            </ActionButton>
          </View>
        ) : null}

        {step === "progress" ? (
          <View className="gap-5">
            <StatusBanner
              icon="Globe"
              message={
                registrationComplete
                  ? "Registration is complete. DNS and SSL can take a few more minutes."
                  : registrationUncertain
                    ? "The registrar result is still being reconciled. You will not be charged again."
                    : registrationFailed
                      ? order.data?.paymentStatus === "REFUNDED"
                        ? "Registration failed and your payment was refunded."
                        : "Registration failed. Your refund is being processed or reviewed."
                      : "Registration starts once payment is confirmed."
              }
              title={
                registrationComplete
                  ? "Domain registered"
                  : registrationUncertain
                    ? "Confirming registrar result"
                    : registrationFailed
                      ? "Registration failed"
                      : "Domain order status"
              }
              tone={
                registrationComplete
                  ? "success"
                  : registrationUncertain
                    ? "warning"
                    : registrationFailed
                      ? "destructive"
                      : "primary"
              }
            />
            <View className="gap-4 border-y border-border py-5">
              <View className="flex-row justify-between gap-4">
                <Text className="text-sm text-muted-foreground">Payment</Text>
                <Text className="text-sm font-extrabold text-foreground">
                  {order.data
                    ? (DOMAIN_PAYMENT_LABEL[order.data.paymentStatus] ??
                      "Checking")
                    : "Checking"}
                </Text>
              </View>
              <View className="flex-row justify-between gap-4">
                <Text className="text-sm text-muted-foreground">
                  Registration
                </Text>
                <Text className="text-sm font-extrabold text-foreground">
                  {order.data
                    ? (DOMAIN_REGISTRATION_LABEL[
                        order.data.registrationStatus
                      ] ?? "Waiting")
                    : "Waiting"}
                </Text>
              </View>
            </View>
            <ActionButton onPress={reset} variant="outline">
              Back to domains
            </ActionButton>
          </View>
        ) : null}
      </StepTransition>
      <Modal
        ref={disconnectSheet.ref}
        title={
          selectedConnection
            ? `Stop using ${selectedConnection.hostname}?`
            : "Disconnect domain"
        }
        snapPoints={[]}
        enableDynamicSizing
        enablePanDownToClose={!disconnect.isPending}
      >
        <BottomSheetView>
          <View className="gap-4 px-5 pb-8">
            {selectedConnection ? (
              <Text className="text-sm [-rn-line-height:22] text-foreground">
                {domainDisconnectMessage(selectedConnection)}
              </Text>
            ) : null}
            <ActionButton
              isLoading={disconnect.isPending}
              loadingLabel="Disconnecting"
              onPress={() => {
                if (!selectedConnection) return
                disconnect.mutate({ connectionId: selectedConnection.id })
              }}
              variant="destructive"
            >
              Disconnect
            </ActionButton>
            <ActionButton
              disabled={disconnect.isPending}
              onPress={() => disconnectSheet.dismiss()}
              variant="outline"
            >
              Go back
            </ActionButton>
          </View>
        </BottomSheetView>
      </Modal>
    </KeyboardAwareScrollView>
  )
}
