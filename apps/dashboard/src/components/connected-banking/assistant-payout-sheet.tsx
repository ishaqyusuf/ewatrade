"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import {
  type AssistantPayoutDraft,
  useAssistantPayoutDraft,
} from "@/hooks/use-assistant-payout-draft"
import {
  type FinanceSheetMode,
  useFinanceParams,
} from "@/hooks/use-finance-params"
import { useTRPC } from "@/trpc/client"
import { Button, ControlField, Input, SelectControl } from "@ewatrade/ui"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery } from "@tanstack/react-query"
import { useDeferredValue, useState } from "react"
import {
  type BankConnection,
  PROVIDERS,
  maskedNumber,
} from "./connected-banking-model"
import { ConnectedPayouts } from "./connected-payouts"

const title = "Finish payout"

type FinanceTarget = {
  financeSheet: FinanceSheetMode
  bankDraftMoneyKind?: "TRANSFER" | "OWNER_WITHDRAWAL"
  billId?: string
  supplierId?: string
}

export function AssistantPayoutSheet({
  canUseFinance,
  draftId,
  isOwner,
}: {
  canUseFinance: boolean
  draftId: string | null
  isOwner: boolean
}) {
  const draft = useAssistantPayoutDraft(draftId)
  if (!draftId || draft.isError)
    return (
      <SheetFrame title={title}>
        <FormFeedback appearance="dashboard">
          This payout draft may have expired. Open it in the same business and
          Store where you made it.
        </FormFeedback>
      </SheetFrame>
    )
  if (!draft.data)
    return (
      <SheetFrame title={title}>
        <output>Loading payout draft…</output>
      </SheetFrame>
    )
  return (
    <PayoutDraft
      key={draftId}
      canUseFinance={canUseFinance}
      draft={draft.data}
      isOwner={isOwner}
    />
  )
}

function PayoutDraft({
  canUseFinance,
  draft,
  isOwner,
}: {
  canUseFinance: boolean
  draft: AssistantPayoutDraft
  isOwner: boolean
}) {
  const trpc = useTRPC()
  const { bankConnectionId, close, setParams } = useFinanceParams()
  const connections = useQuery(
    trpc.connectedBanking.connections.queryOptions({
      includeDisconnected: Boolean(draft.payout),
    }),
  )
  const eligible = (connections.data ?? []).filter(
    (connection) =>
      connection.status === "CONNECTED" && connection.readiness.payouts,
  )
  const source = draft.payout
    ? connections.data?.find(
        (connection) => draft.payout?.connectionId === connection.id,
      )
    : eligible.find((connection) => connection.id === bankConnectionId)
  const scope = {
    connectionId: source?.id ?? "",
    connectionVersion: source?.connectionVersion ?? 0,
  }
  const hasLink = useQuery(
    trpc.connectedBanking.payout.hasFinanceLink.queryOptions(scope, {
      enabled: Boolean(source) && !draft.payout,
    }),
  )
  const link = useQuery(
    trpc.connectedBanking.finance.accounts.queryOptions(scope, {
      enabled: canUseFinance && hasLink.data?.linked === true,
    }),
  )

  function goBack() {
    void setParams({ bankConnectionId: null })
  }

  if (source && draft.payout)
    return (
      <ConnectedPayouts
        canUseFinance={canUseFinance}
        connection={source}
        isOwner={isOwner}
        initialPayoutId={draft.payout.id}
        assistantDraft={draft}
        onBack={() => void close()}
      />
    )
  if (source && hasLink.isSuccess && !hasLink.data.linked)
    return (
      <ConnectedPayouts
        key={source.id}
        canUseFinance={canUseFinance}
        connection={source}
        isOwner={isOwner}
        assistantDraft={draft}
        onBack={goBack}
      />
    )

  return (
    <SheetFrame
      title={title}
      back={source ? { label: "Funding account", onClick: goBack } : undefined}
    >
      {connections.isPending ? (
        <output>Loading connected accounts…</output>
      ) : connections.isError || (draft.payout && !source) ? (
        <FormFeedback appearance="dashboard">
          Could not open the connected account for this payout.
        </FormFeedback>
      ) : (
        <div className="grid gap-4">
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt>Draft amount</dt>
              <dd>{formatFinanceMoney(draft.amountMinor, "NGN")}</dd>
            </div>
            {draft.payee ? (
              <div className="flex justify-between gap-4">
                <dt>Draft payee</dt>
                <dd className="break-words text-right">{draft.payee}</dd>
              </div>
            ) : null}
            {draft.purpose ? (
              <div className="flex justify-between gap-4">
                <dt>Purpose</dt>
                <dd className="break-words text-right">{draft.purpose}</dd>
              </div>
            ) : null}
          </dl>
          {!source ? (
            eligible.length ? (
              <ControlField label="Pay from">
                <SelectControl
                  value=""
                  options={[
                    { value: "", label: "Choose a connected account" },
                    ...eligible.map((connection) => ({
                      value: connection.id,
                      label: accountLabel(connection),
                    })),
                  ]}
                  onValueChange={(connectionId) =>
                    void setParams({ bankConnectionId: connectionId || null })
                  }
                />
              </ControlField>
            ) : (
              <FormFeedback appearance="dashboard">
                No connected account is available for payouts.
              </FormFeedback>
            )
          ) : hasLink.data?.linked && !canUseFinance ? (
            <FormFeedback appearance="dashboard">
              This funding account is linked to Finance and requires Finance
              access to send a payout.
            </FormFeedback>
          ) : hasLink.isError ||
            link.isError ||
            (link.isSuccess && !link.data.link) ? (
            <FormFeedback appearance="dashboard">
              Could not check the Finance link for this account.
            </FormFeedback>
          ) : !link.data?.link ? (
            <output>Checking the Finance link…</output>
          ) : (
            <FinanceTargetPicker
              key={source.id}
              bookId={link.data.link.bookId}
              choose={(target) =>
                void setParams({
                  financeSheet: target.financeSheet,
                  bankDraftMoneyKind: target.bankDraftMoneyKind ?? null,
                  billId: target.billId ?? null,
                  supplierId: target.supplierId ?? null,
                })
              }
            />
          )}
        </div>
      )}
    </SheetFrame>
  )
}

function accountLabel(connection: BankConnection) {
  return `${PROVIDERS[connection.provider].short} · ${connection.accountName || maskedNumber(connection.accountNumberSuffix)}`
}

function FinanceTargetPicker({
  bookId,
  choose,
}: {
  bookId: string
  choose: (target: FinanceTarget) => void
}) {
  const trpc = useTRPC()
  const [mode, setMode] = useState<
    "bill" | "pay-supplier" | "supplier-advance" | null
  >(null)
  const [search, setSearch] = useState("")
  const query = useDeferredValue(search.trim()) || undefined
  const bills = useQuery(
    trpc.finance.bills.queryOptions(
      { bookId, status: "OPEN", query, limit: 30 },
      { enabled: mode === "bill" },
    ),
  )
  const suppliers = useQuery(
    trpc.finance.suppliers.queryOptions(
      { bookId, query, limit: 30 },
      { enabled: mode === "pay-supplier" || mode === "supplier-advance" },
    ),
  )

  if (mode) {
    const isBill = mode === "bill"
    const result = isBill ? bills : suppliers
    const options = isBill
      ? (bills.data?.items ?? []).map((bill) => ({
          value: bill.id,
          label: `${bill.payeeName} · ${bill.description}`,
        }))
      : (suppliers.data?.data ?? []).map((supplier) => ({
          value: supplier.id,
          label: supplier.name,
        }))
    return (
      <div className="grid gap-3">
        <ControlField label={isBill ? "Search bills" : "Search suppliers"}>
          <Input
            value={search}
            maxLength={160}
            onChange={(event) => setSearch(event.target.value)}
          />
        </ControlField>
        {result.isPending ? (
          <output>Loading…</output>
        ) : result.isError ? (
          <FormFeedback appearance="dashboard">
            Could not load Finance records.
          </FormFeedback>
        ) : (
          <ControlField label={isBill ? "Bill to pay" : "Supplier"}>
            <SelectControl
              value=""
              options={[
                {
                  value: "",
                  label: options.length
                    ? "Choose a record"
                    : "No matching records",
                },
                ...options,
              ]}
              onValueChange={(id) => {
                if (!id) return
                if (mode === "bill")
                  choose({ financeSheet: "pay-bill", billId: id })
                else choose({ financeSheet: mode, supplierId: id })
              }}
            />
          </ControlField>
        )}
        <Button
          type="button"
          className="justify-self-start"
          variant="ghost"
          onClick={() => {
            setMode(null)
            setSearch("")
          }}
        >
          Back to payout purpose
        </Button>
      </div>
    )
  }

  return (
    <div className="grid gap-2">
      <h3 className="text-sm font-medium">What is this payment for?</h3>
      <Button
        type="button"
        variant="outline"
        onClick={() => choose({ financeSheet: "expense" })}
      >
        New expense
      </Button>
      <Button type="button" variant="outline" onClick={() => setMode("bill")}>
        Pay a bill
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => setMode("pay-supplier")}
      >
        Pay a supplier
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => setMode("supplier-advance")}
      >
        Supplier advance
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          choose({ financeSheet: "money", bankDraftMoneyKind: "TRANSFER" })
        }
      >
        Transfer between accounts
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          choose({
            financeSheet: "money",
            bankDraftMoneyKind: "OWNER_WITHDRAWAL",
          })
        }
      >
        Owner withdrawal
      </Button>
    </div>
  )
}
