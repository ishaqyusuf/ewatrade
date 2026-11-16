"use client"
import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useFinanceParams } from "@/hooks/use-finance-params"
import { useTRPC } from "@/trpc/client"
import { Button, Skeleton } from "@ewatrade/ui"
import { useQuery } from "@tanstack/react-query"
import { type ReactNode, useCallback } from "react"
import { AssistantPayoutSheet } from "./assistant-payout-sheet"
import { CredentialsSheet } from "./connect-form"
import { ConnectedAccountDetail } from "./connected-account-detail"
import {
  type BankProvider,
  PROVIDERS,
  providerFromParam,
} from "./connected-banking-model"
import { PreviewBadge } from "./connected-banking-parts"
import { ConnectedPayouts } from "./connected-payouts"
import { GuidedSetup, SetupProgressBar } from "./guided-setup"
import { ProviderChooser } from "./provider-chooser"
import {
  useBankConnections,
  useBankingActor,
  useConnectBankNavigation,
  useConnectedBankingAvailability,
} from "./use-connected-banking"

const CHOOSER_TITLE = "Connect business account"

/**
 * Finance sheet mode "connect-bank": chooser, guided setup, connect form,
 * account detail, payout review and key replacement.
 */
export function ConnectedBankingSheet({
  canUseFinance,
  closeLockedRef,
  onClose,
}: {
  canUseFinance: boolean
  closeLockedRef: { current: boolean }
  onClose: () => Promise<void>
}) {
  const {
    bankView,
    bankProvider,
    bankConnectionId,
    bankPayoutId,
    bankDraftId,
    setParams,
  } = useFinanceParams()
  const navigate = useConnectBankNavigation()
  const availability = useConnectedBankingAvailability()
  const enabled = availability.enabled
  const actor = useBankingActor(enabled)
  const trpc = useTRPC()
  const provider = providerFromParam(bankProvider)
  // A view missing what it needs falls back to the chooser.
  const view =
    (bankView === "setup" || bankView === "connect") && !provider
      ? "choose"
      : (bankView === "detail" ||
            bankView === "replace" ||
            bankView === "payouts") &&
          !bankConnectionId
        ? "choose"
        : (bankView ?? "choose")
  const needsProgress = view === "choose" || view === "setup"
  const progress = useQuery(
    trpc.connectedBanking.setupProgress.queryOptions(undefined, {
      enabled: enabled && needsProgress,
      retry: false,
    }),
  )
  const connections = useBankConnections(
    enabled &&
      (view === "choose" ||
        view === "detail" ||
        view === "replace" ||
        view === "payouts"),
  )
  const onBusy = useCallback(
    (busy: boolean) => {
      closeLockedRef.current = busy
    },
    [closeLockedRef],
  )
  const close = () => void onClose()
  const manual = () =>
    void setParams({
      financeSheet: "bank-details",
      paymentAccountId: null,
      bankView: null,
      bankProvider: null,
      bankConnectionId: null,
      bankPayoutId: null,
      bankDraftId: null,
      bankDraftMoneyKind: null,
    })

  if (availability.pending)
    return (
      <Frame title={CHOOSER_TITLE}>
        <Loading />
      </Frame>
    )
  if (!enabled)
    return (
      <Frame title={CHOOSER_TITLE}>
        <p className="text-sm text-muted-foreground">
          Connected bank accounts aren't available yet.
        </p>
      </Frame>
    )

  if (view === "assistant-payout") {
    if (actor.pending)
      return (
        <Frame title="Finish payout">
          <Loading />
        </Frame>
      )
    if (!actor.ready || !actor.canRefresh)
      return (
        <Frame title="Finish payout">
          <p className="text-sm text-muted-foreground">
            Open this payout in a business where you are an owner or admin.
          </p>
        </Frame>
      )
    return (
      <AssistantPayoutSheet
        canUseFinance={canUseFinance}
        draftId={bankDraftId}
        isOwner={actor.isOwner}
      />
    )
  }

  if ((view === "setup" || view === "connect") && provider) {
    if (view === "connect")
      return (
        <CredentialsSheet
          key={`connect:${provider}`}
          provider={provider}
          mode={{ kind: "connect" }}
          runtimeEnvironment={availability.environment}
          businessName={actor.businessName}
          isOwner={actor.isOwner}
          onBusy={onBusy}
          onSetup={() => navigate("setup", { provider })}
          onClose={close}
          onView={(connectionId) => navigate("detail", { connectionId })}
        />
      )
    const row = progress.data?.find((item) => item.provider === provider)
    return (
      <SheetFrame
        title={`Set up ${PROVIDERS[provider].name}`}
        header={
          <div className="grid gap-2">
            <PreviewBadge className="w-fit" />
            {row ? (
              <SetupProgressBar
                provider={provider}
                completed={row.completedSteps}
              />
            ) : null}
          </div>
        }
        footer={
          <>
            <Button
              type="button"
              variant="link"
              className="mr-auto h-auto px-0"
              onClick={() => navigate("connect", { provider })}
            >
              Already set up? Connect existing account
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Save and close
            </Button>
          </>
        }
      >
        {progress.isError ? (
          <FormFeedback appearance="dashboard">
            {progress.error.message}
          </FormFeedback>
        ) : !row || !actor.ready ? (
          <Loading />
        ) : (
          <GuidedSetup
            key={provider}
            provider={provider}
            progress={row}
            businessName={actor.businessName}
            isOwner={actor.isOwner}
            onConnect={() => navigate("connect", { provider })}
            onSetUpOther={(other: BankProvider) =>
              navigate("setup", { provider: other })
            }
            onManual={canUseFinance ? manual : undefined}
          />
        )}
      </SheetFrame>
    )
  }

  if (
    (view === "detail" || view === "replace" || view === "payouts") &&
    bankConnectionId
  ) {
    const connection = connections.data?.find(
      (row) => row.id === bankConnectionId,
    )
    if (connections.isPending || !actor.ready)
      return (
        <Frame title="Connected account">
          <Loading />
        </Frame>
      )
    if (connections.isError || !connection)
      return (
        <Frame title="Connected account">
          <FormFeedback appearance="dashboard">
            {connections.error?.message ??
              "This connection is no longer active. It may have been disconnected."}
          </FormFeedback>
        </Frame>
      )
    if (view === "payouts" && actor.canRefresh)
      return (
        <ConnectedPayouts
          key={`${connection.id}:${bankPayoutId ?? ""}`}
          canUseFinance={canUseFinance}
          connection={connection}
          isOwner={actor.isOwner}
          initialPayoutId={bankPayoutId}
          onBack={() => navigate("detail", { connectionId: connection.id })}
        />
      )
    if (view === "replace")
      return (
        <CredentialsSheet
          key={`replace:${connection.id}`}
          provider={connection.provider}
          mode={{ kind: "replace", connection }}
          runtimeEnvironment={availability.environment}
          businessName={actor.businessName}
          isOwner={actor.isOwner}
          onBusy={onBusy}
          onSetup={() => navigate("setup", { provider: connection.provider })}
          onClose={close}
          onView={(connectionId) => navigate("detail", { connectionId })}
          onBack={() => navigate("detail", { connectionId: connection.id })}
        />
      )
    return (
      <ConnectedAccountDetail
        key={connection.id}
        canUseFinance={canUseFinance}
        connection={connection}
        isOwner={actor.isOwner}
        canRefresh={actor.canRefresh}
        onReplace={() => navigate("replace", { connectionId: connection.id })}
        onReconnect={() =>
          navigate("connect", { provider: connection.provider })
        }
        onClose={close}
      />
    )
  }

  return (
    <SheetFrame
      title={CHOOSER_TITLE}
      header={<PreviewBadge className="w-fit" />}
      footer={
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
      }
    >
      {progress.isError || connections.isError ? (
        <FormFeedback appearance="dashboard">
          {(progress.error ?? connections.error)?.message}
        </FormFeedback>
      ) : progress.isPending || connections.isPending ? (
        <Loading />
      ) : (
        <ProviderChooser
          initial={provider}
          progress={progress.data}
          connections={connections.data}
          onConnect={(next) => navigate("connect", { provider: next })}
          onSetup={(next) => navigate("setup", { provider: next })}
          onView={(connectionId) => navigate("detail", { connectionId })}
          onManual={canUseFinance ? manual : undefined}
        />
      )}
    </SheetFrame>
  )
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SheetFrame title={title} header={<PreviewBadge className="w-fit" />}>
      {children}
    </SheetFrame>
  )
}

function Loading() {
  return (
    <output aria-live="polite" className="grid gap-3">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-16 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
    </output>
  )
}
