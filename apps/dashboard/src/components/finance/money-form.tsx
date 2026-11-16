"use client"
import { FieldGroup, Input, MoneyInput } from "@ewatrade/ui"
import { financePostingDayStart } from "@ewatrade/utils/finance-posting-date"

import { PROVIDERS } from "@/components/connected-banking/connected-banking-model"
import {
  type ConnectedPayoutRecipient,
  ConnectedPayoutRecipientFields,
} from "@/components/connected-banking/connected-payout-recipient-fields"
import { FormFeedback } from "@/components/forms/form-feedback"
import {
  FormDatePicker,
  FormRadioChoices,
  FormSelectControl,
} from "@/components/forms/form-controls"
import { useFinanceCommand } from "@/hooks/use-finance-command"
import type { AssistantFinancePayoutDraft } from "@/hooks/use-assistant-payout-draft"
import { useFinanceParams } from "@/hooks/use-finance-params"
import { useZodForm } from "@/hooks/use-zod-form"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"

import { parseFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery } from "@tanstack/react-query"
import { type ReactNode, useRef, useState } from "react"
import { z } from "zod"
import {
  type ConnectedMoneyPayout,
  ConnectedMoneyReview,
} from "./connected-money-review"
import { useFinanceForm } from "./form-context"
import {
  FinanceDetails,
  FinanceField,
  FinanceFormFooter,
  FinanceReview,
} from "./form-fields"
import {
  amountInput,
  balanceChange,
  changes,
  dayIn,
  minorOf,
  moneyAccounts,
  moneyText,
  overdrawWarning,
  paidFromOptions,
  plainDay,
  todayIn,
  useMoneyBalances,
} from "./review-changes"
import type { FinanceBook } from "./types"
import { useCompleteFinanceForm } from "./use-complete-finance-form"

const schema = z
  .object({
    kind: z.enum([
      "TRANSFER",
      "OWNER_CONTRIBUTION",
      "OWNER_WITHDRAWAL",
      "OPENING_BALANCE",
    ]),
    accountId: z.string().min(1, "Choose an account."),
    destinationAccountId: z.string(),
    amount: z.string().refine((value) => {
      try {
        parseFinanceMoney(value)
        return true
      } catch {
        return false
      }
    }, "Enter an amount above zero, like 100000."),
    description: z
      .string()
      .trim()
      .min(1, "Add a short note, like Banked takings.")
      .max(500, "Use 500 characters or fewer."),
    date: z.string().min(1, "Pick a date."),
  })
  .superRefine((value, ctx) => {
    if (
      value.kind === "TRANSFER" &&
      (!value.destinationAccountId ||
        value.destinationAccountId === value.accountId)
    )
      ctx.addIssue({
        code: "custom",
        path: ["destinationAccountId"],
        message: "Choose a different account to move it to.",
      })
  })
type Values = z.infer<typeof schema>

const movementLabels: Record<Values["kind"], string> = {
  TRANSFER: "Moved between accounts",
  OWNER_CONTRIBUTION: "Owner put money in",
  OWNER_WITHDRAWAL: "Owner took money out",
  OPENING_BALANCE: "Starting balance",
}
export function FinanceMoneyForm({
  book,
  assistantDraft,
}: { book: FinanceBook; assistantDraft?: AssistantFinancePayoutDraft }) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const { setLocked } = useFinanceForm()
  const currency = book.currencyCode
  const balances = useMoneyBalances(book.id)
  const [review, setReview] = useState<Values | null>(null)
  const [connectedReview, setConnectedReview] = useState<{
    payout: ConnectedMoneyPayout
    values: Values
  } | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState<string | null>(null)
  const pendingPrepare = useRef(false)
  const request = useRef<{ binding: string; operationId: string } | null>(null)
  const [recipientDraft, setRecipientDraft] = useState<{
    key: string
    details: ConnectedPayoutRecipient
  } | null>(null)
  const accounts = moneyAccounts(book.accounts)
  const fundingAccounts = assistantDraft
    ? accounts.filter((account) => account.id === assistantDraft.accountId)
    : accounts
  const name = (id: string) =>
    accounts.find((account) => account.id === id)?.name ?? ""
  const command = useFinanceCommand(
    useCompleteFinanceForm(
      review
        ? review.kind === "TRANSFER"
          ? `Moved ${moneyText(minorOf(review.amount), currency)} from ${name(review.accountId)} to ${name(review.destinationAccountId)}.`
          : `Recorded ${moneyText(minorOf(review.amount), currency)} for ${name(review.accountId)}.`
        : undefined,
    ),
    book.id,
    "recordMoney",
  )
  const { close, moneyFromId } = useFinanceParams()
  const mutation = useMutation(trpc.finance.recordMoney.mutationOptions())
  const startDay = dayIn(book.startsAt, book.timezone)
  const datedSchema = schema.superRefine((value, ctx) => {
    if (value.kind !== "OPENING_BALANCE" && value.date < startDay)
      ctx.addIssue({
        code: "custom",
        path: ["date"],
        message: `Pick ${plainDay(startDay)} or later. That's when you started using Finance.`,
      })
  })
  const form = useZodForm<Values>(datedSchema, {
    defaultValues: {
      kind: assistantDraft?.moneyKind ?? "TRANSFER",
      accountId:
        assistantDraft?.accountId ??
        (accounts.some((account) => account.id === moneyFromId)
          ? (moneyFromId ?? "")
          : ""),
      destinationAccountId: "",
      amount: assistantDraft ? amountInput(assistantDraft.amountMinor) : "",
      description: assistantDraft?.purpose ?? "",
      date: todayIn(book.timezone),
    },
  })
  const kind = form.watch("kind")
  const accountId = form.watch("accountId")
  const destinationId = form.watch("destinationAccountId")
  const outgoing = kind === "TRANSFER" || kind === "OWNER_WITHDRAWAL"
  const bankSource =
    outgoing &&
    accounts.some(
      (account) => account.id === accountId && account.purpose === "BANK",
    )
  const sources = useQuery(
    trpc.connectedBanking.finance.sources.queryOptions(
      { bookId: book.id },
      { enabled: bankSource, retry: false },
    ),
  )
  const currentLink = bankSource
    ? sources.data?.find((source) => source.accountId === accountId)
    : undefined
  const linked =
    assistantDraft && currentLink?.connectionId !== assistantDraft.connectionId
      ? undefined
      : currentLink
  const eligibleDestinations = linked
    ? accounts.filter(
        (account) =>
          account.id !== accountId &&
          account.purpose === "BANK" &&
          account.bankName &&
          /^\d{10}$/.test(account.bankAccountNumber ?? ""),
      )
    : accounts
  const destination =
    kind === "TRANSFER"
      ? eligibleDestinations.find((account) => account.id === destinationId)
      : undefined
  const recipientKey = linked
    ? `${linked.connectionId}:${linked.connectionVersion}:${kind}:${destinationId}`
    : ""
  const activeRecipient =
    recipientDraft?.key === recipientKey ? recipientDraft.details : undefined
  const recipient = {
    bankCode: activeRecipient?.bankCode ?? "",
    accountNumber:
      destination?.bankAccountNumber ?? activeRecipient?.accountNumber ?? "",
  }
  const canRecord =
    !assistantDraft && (!bankSource || (sources.isSuccess && !linked))

  async function reviewMovement(values: Values) {
    if (pendingPrepare.current || (bankSource && !sources.isSuccess)) return
    setPrepareError(null)
    if (!linked) {
      if (canRecord) setReview(values)
      return
    }
    const destinationAccountId = destination?.id
    if (
      !linked.canSend ||
      (values.kind !== "TRANSFER" && values.kind !== "OWNER_WITHDRAWAL") ||
      (values.kind === "TRANSFER" && !destinationAccountId)
    )
      return
    if (!recipient.bankCode || !/^\d{10}$/.test(recipient.accountNumber)) {
      setPrepareError(
        "Choose a recipient bank and enter its 10-digit account number.",
      )
      return
    }
    const financeDetails = {
      bookId: book.id,
      accountId: values.accountId,
      description: values.description,
    }
    const payload = {
      connectionId: linked.connectionId,
      connectionVersion: linked.connectionVersion,
      ...recipient,
      amountMinor: parseFinanceMoney(values.amount),
      ...(assistantDraft ? { assistantDraftId: assistantDraft.draftId } : {}),
      finance:
        values.kind === "TRANSFER" && destinationAccountId
          ? {
              ...financeDetails,
              kind: "TRANSFER" as const,
              destinationAccountId,
            }
          : { ...financeDetails, kind: "OWNER_WITHDRAWAL" as const },
    }
    const binding = JSON.stringify([linked.mappingRevision, payload])
    if (request.current?.binding !== binding)
      request.current = { binding, operationId: crypto.randomUUID() }
    const generation = getDataCacheGeneration()
    pendingPrepare.current = true
    setPreparing(true)
    setLocked(true)
    try {
      const payout = await client.connectedBanking.payout.prepare.mutate({
        ...payload,
        clientIntentId: request.current.operationId,
      })
      if (generation !== getDataCacheGeneration()) return
      if (payout.expired) {
        request.current = null
        setPrepareError(
          "This payout review expired. Review the transfer again.",
        )
        return
      }
      setRecipientDraft(null)
      setConnectedReview({ payout, values })
    } catch (error) {
      if (generation === getDataCacheGeneration())
        setPrepareError(
          error instanceof Error
            ? error.message
            : "Could not prepare this payout.",
        )
    } finally {
      pendingPrepare.current = false
      setPreparing(false)
      setLocked(false)
    }
  }

  function submit(values: Values) {
    if (!canRecord) return
    const shared = {
      bookId: book.id,
      accountId: values.accountId,
      amountMinor: parseFinanceMoney(values.amount),
      description: values.description,
      effectiveAt:
        values.kind === "OPENING_BALANCE"
          ? new Date(book.startsAt)
          : financePostingDayStart(values.date, book.startsAt),
    }
    const payload =
      values.kind === "TRANSFER"
        ? {
            ...shared,
            kind: values.kind,
            destinationAccountId: values.destinationAccountId,
          }
        : { ...shared, kind: values.kind }
    void command.run({
      payload,
      write: (clientCommandId) =>
        mutation.mutateAsync({ ...payload, clientCommandId }),
    })
  }
  let reviewDialog: ReactNode = null
  if (review) {
    const amount = minorOf(review.amount)
    const money = moneyText(amount, currency)
    const from = name(review.accountId)
    const sentence = {
      TRANSFER: (
        <>
          You're moving <b>{money}</b> from {from} to{" "}
          {name(review.destinationAccountId)}.
        </>
      ),
      OWNER_CONTRIBUTION: (
        <>
          The owner put <b>{money}</b> into {from}.
        </>
      ),
      OWNER_WITHDRAWAL: (
        <>
          The owner took <b>{money}</b> out of {from}.
        </>
      ),
      OPENING_BALANCE: (
        <>
          {from} held <b>{money}</b> on {plainDay(startDay)}, when you started
          using Finance.
        </>
      ),
    }[review.kind]
    const out = review.kind === "TRANSFER" || review.kind === "OWNER_WITHDRAWAL"
    reviewDialog = (
      <FinanceReview
        alert={{
          title: {
            TRANSFER: `Move ${money} from ${from} to ${name(review.destinationAccountId)}?`,
            OWNER_CONTRIBUTION: `Record ${money} put into ${from}?`,
            OWNER_WITHDRAWAL: `Record ${money} taken out of ${from}?`,
            OPENING_BALANCE: `Start ${from} at ${money}?`,
          }[review.kind],
        }}
        command={command}
        confirmDisabled={!canRecord}
        onBack={() => setReview(null)}
        onConfirm={() => submit(review)}
        confirmLabel={
          {
            TRANSFER: "Move money",
            OWNER_CONTRIBUTION: "Record money put in",
            OWNER_WITHDRAWAL: "Record money taken out",
            OPENING_BALANCE: "Add starting balance",
          }[review.kind]
        }
        sentence={sentence}
        changes={changes([
          balanceChange(
            balances,
            review.accountId,
            out ? -amount : amount,
            currency,
          ),
          review.kind === "TRANSFER"
            ? balanceChange(
                balances,
                review.destinationAccountId,
                amount,
                currency,
              )
            : null,
          review.kind === "OWNER_CONTRIBUTION"
            ? { label: "Owner's money", after: `+${money}` }
            : review.kind === "OWNER_WITHDRAWAL"
              ? { label: "Owner's money", after: `−${money}` }
              : null,
        ])}
        warning={
          !canRecord
            ? "The source account changed. Go back to review the movement again."
            : out
              ? overdrawWarning(balances, review.accountId, amount, currency)
              : undefined
        }
      >
        <FinanceDetails
          rows={[
            ["What", movementLabels[review.kind]],
            [
              "Date",
              review.kind === "OPENING_BALANCE"
                ? plainDay(startDay)
                : plainDay(review.date),
            ],
            ["Note", review.description],
          ]}
        />
      </FinanceReview>
    )
  }
  return (
    <>
      {connectedReview ? (
        <ConnectedMoneyReview
          key={connectedReview.payout.id}
          payout={connectedReview.payout}
          sourceName={name(connectedReview.values.accountId)}
          destinationName={name(connectedReview.values.destinationAccountId)}
          description={connectedReview.values.description}
          onBack={() => setConnectedReview(null)}
        />
      ) : (
        reviewDialog
      )}
      <form onSubmit={form.handleSubmit(reviewMovement)}>
        <fieldset disabled={preparing} className="min-w-0">
          <FieldGroup className="min-w-0 grid gap-5">
            <FinanceField label="What happened?">
              <FormRadioChoices
                control={form.control}
                name="kind"
                label="What happened?"
                options={[
                  { value: "TRANSFER", label: movementLabels.TRANSFER },
                  {
                    value: "OWNER_CONTRIBUTION",
                    label: movementLabels.OWNER_CONTRIBUTION,
                  },
                  {
                    value: "OWNER_WITHDRAWAL",
                    label: movementLabels.OWNER_WITHDRAWAL,
                  },
                  {
                    value: "OPENING_BALANCE",
                    label: movementLabels.OPENING_BALANCE,
                    hint: `What an account held on ${plainDay(startDay)}, when you started using Finance.`,
                  },
                ].filter(
                  (option) =>
                    !assistantDraft ||
                    option.value === assistantDraft.moneyKind,
                )}
              />
            </FinanceField>
            <FinanceField
              label={
                kind === "TRANSFER" || kind === "OWNER_WITHDRAWAL"
                  ? "From"
                  : kind === "OWNER_CONTRIBUTION"
                    ? "Into"
                    : "Account"
              }
              error={form.formState.errors.accountId?.message}
            >
              <FormSelectControl
                control={form.control}
                name="accountId"
                placeholder="Choose an account"
                options={paidFromOptions(
                  fundingAccounts,
                  balances,
                  currency,
                  false,
                )}
              />
            </FinanceField>
            {kind === "TRANSFER" ? (
              <FinanceField
                label="To"
                error={form.formState.errors.destinationAccountId?.message}
              >
                <FormSelectControl
                  control={form.control}
                  name="destinationAccountId"
                  placeholder="Choose an account"
                  options={paidFromOptions(
                    eligibleDestinations,
                    balances,
                    currency,
                    false,
                  )}
                />
              </FinanceField>
            ) : null}
            {bankSource && sources.isPending ? (
              <output className="text-sm text-muted-foreground">
                Checking bank connection…
              </output>
            ) : null}
            {bankSource && sources.isError ? (
              <FormFeedback appearance="dashboard">
                Could not check the bank connection. Reopen Move money to try
                again.
              </FormFeedback>
            ) : null}
            {assistantDraft && sources.isSuccess && !linked ? (
              <FormFeedback appearance="dashboard">
                This funding account is no longer linked to the connected bank.
              </FormFeedback>
            ) : linked && !linked.canSend ? (
              <FormFeedback appearance="dashboard">
                This account is linked to {PROVIDERS[linked.provider].short}.
                Sending from this account is currently unavailable.
              </FormFeedback>
            ) : null}
            {linked?.canSend &&
            kind === "TRANSFER" &&
            eligibleDestinations.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Add bank details to another Finance account before sending to
                it.
              </p>
            ) : null}
            {linked?.canSend && (kind === "OWNER_WITHDRAWAL" || destination) ? (
              <ConnectedPayoutRecipientFields
                key={recipientKey}
                connectionId={linked.connectionId}
                connectionVersion={linked.connectionVersion}
                recipient={recipient}
                onChange={(details) =>
                  setRecipientDraft({ key: recipientKey, details })
                }
                disabled={preparing}
                savedBankName={destination?.bankName ?? undefined}
              />
            ) : null}
            <FinanceField
              label="Amount"
              error={form.formState.errors.amount?.message}
            >
              <MoneyInput
                currencyCode={book.currencyCode}
                inputMode="decimal"
                placeholder="0.00"
                {...form.register("amount")}
              />
            </FinanceField>
            <FinanceField
              label="Note"
              error={form.formState.errors.description?.message}
            >
              <Input
                {...form.register("description")}
                placeholder="Banked takings"
              />
            </FinanceField>
            {kind === "OPENING_BALANCE" ? (
              <p className="text-sm text-muted-foreground">
                Starting balances are dated {plainDay(startDay)}, the day you
                started using Finance. Add one per account. Money added later is
                a separate movement.
              </p>
            ) : linked ? (
              <p className="text-sm text-muted-foreground">
                Send through {PROVIDERS[linked.provider].short}. Finance uses
                the date of the matching statement debit.
              </p>
            ) : (
              <FinanceField
                label="Date"
                error={form.formState.errors.date?.message}
              >
                <FormDatePicker
                  control={form.control}
                  name="date"
                  min={startDay}
                  max={todayIn(book.timezone)}
                />
              </FinanceField>
            )}
            {prepareError ? (
              <FormFeedback appearance="dashboard">{prepareError}</FormFeedback>
            ) : null}
            <FinanceFormFooter
              onCancel={() => void close()}
              isSubmitting={preparing}
              disabled={
                Boolean(assistantDraft && !linked) ||
                (bankSource && !sources.isSuccess) ||
                Boolean(
                  linked &&
                    (!linked.canSend || (kind === "TRANSFER" && !destination)),
                )
              }
              submitLabel={preparing ? "Verifying recipient…" : "Review"}
            />
          </FieldGroup>
        </fieldset>
      </form>
    </>
  )
}
