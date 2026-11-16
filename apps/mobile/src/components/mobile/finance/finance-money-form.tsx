import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { MoneyField } from "@/components/mobile/money-field"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import {
  type FinanceMoneyKind,
  financeMoneyKinds,
  prepareMoneyMovement,
} from "@/lib/finance-money-input"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery } from "@tanstack/react-query"
import { randomUUID } from "expo-crypto"
import { type Href, useRouter } from "expo-router"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { View } from "react-native"
import type { FinanceMoneyAccount } from "./finance-accounts-screen"
import type { MobileFinanceCommand } from "./finance-command-feedback"
import {
  type ConnectedMoneyRecipient,
  FinanceConnectedMoneyRecipient,
} from "./finance-connected-money-recipient"
import { FinanceFormBody } from "./finance-form-body"
import type { FinanceWorkspace } from "./finance-workspace-gate"

const meanings: Record<FinanceMoneyKind, string> = {
  TRANSFER:
    "Record money already moved between business accounts. Total business money stays the same.",
  OWNER_CONTRIBUTION:
    "Record personal funds the owner already added to the business. This increases owner capital; it is not sales income.",
  OWNER_WITHDRAWAL:
    "Record business money the owner already took for personal use. This reduces owner capital; it is not a business expense.",
  OPENING_BALANCE:
    "Record the balance held when bookkeeping started. This is permitted once per account and is not sales income.",
}
const emptyRecipient: ConnectedMoneyRecipient = {
  bankCode: "",
  accountNumber: "",
}

export function FinanceMoneyForm({
  book,
  accounts,
  bankDetails,
  command,
  feedback,
  canSubmit,
  onDone,
  onBack,
}: {
  book: FinanceWorkspace["book"]
  accounts: FinanceMoneyAccount[]
  bankDetails?: RouterOutputs["businessBanking"]["accounts"]
  command: MobileFinanceCommand
  feedback: ReactNode
  canSubmit: boolean
  onDone: () => void
  onBack: () => void
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const router = useRouter()
  const mutation = useMutation(trpc.finance.recordMoney.mutationOptions())
  const [kind, setKind] = useState<FinanceMoneyKind>("TRANSFER")
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "")
  const [destinationAccountId, setDestinationAccountId] = useState(
    accounts[1]?.id ?? "",
  )
  const [amount, setAmount] = useState("")
  const [description, setDescription] = useState("")
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [recipient, setRecipient] = useState(emptyRecipient)
  const [preparing, setPreparing] = useState(false)
  const request = useRef<AbortController | null>(null)
  const operation = useRef<{ binding: string; id: string } | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const [review, setReview] = useState<ReturnType<
    typeof prepareMoneyMovement
  > | null>(null)
  const [error, setError] = useState<string | null>(null)
  const outgoing = kind === "TRANSFER" || kind === "OWNER_WITHDRAWAL"
  const sources = useQuery(
    trpc.connectedBanking.finance.sources.queryOptions(
      { bookId: book.id },
      {
        enabled: outgoing && canSubmit,
        gcTime: 0,
        retry: false,
        staleTime: 0,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const sourcesReady = sources.isSuccess && sources.isFetchedAfterMount
  const linkedSource =
    outgoing && sourcesReady
      ? sources.data?.find((source) => source.accountId === accountId)
      : undefined
  const connected = linkedSource?.canSend === true
  const destination =
    kind === "TRANSFER" && connected
      ? bankDetails?.find((account) => account.id === destinationAccountId)
      : undefined
  const savedBankName = destination?.bankName?.trim() || undefined
  const savedAccountNumber = destination?.bankAccountNumber?.trim() || undefined
  const needsDestination =
    connected &&
    kind === "TRANSFER" &&
    (!savedBankName ||
      !savedAccountNumber ||
      !/^\d{10}$/.test(savedAccountNumber))

  async function prepare() {
    if (request.current || !canSubmit || (outgoing && !sourcesReady)) return
    try {
      setError(null)
      const draft = prepareMoneyMovement(
        {
          bookId: book.id,
          startsAt: book.startsAt,
          kind,
          accountId,
          destinationAccountId,
          activeAccountIds: accounts.map((a) => a.id),
          amount,
          description,
          date,
        },
        connected ? new Date() : undefined,
      )
      if (!linkedSource) {
        setReview(draft)
        return
      }
      if (!linkedSource.canSend || !outgoing || needsDestination) return
      if (draft.kind !== "TRANSFER" && draft.kind !== "OWNER_WITHDRAWAL") return
      const accountNumber = savedAccountNumber ?? recipient.accountNumber
      if (!recipient.bankCode || !/^\d{10}$/.test(accountNumber))
        throw new Error(
          "Choose a bank and enter the recipient’s 10-digit account number.",
        )
      const finance = {
        bookId: draft.bookId,
        accountId: draft.accountId,
        description: draft.description,
      }
      const payload = {
        connectionId: linkedSource.connectionId,
        connectionVersion: linkedSource.connectionVersion,
        bankCode: recipient.bankCode,
        accountNumber,
        amountMinor: draft.amountMinor,
        finance:
          draft.kind === "TRANSFER"
            ? {
                ...finance,
                kind: draft.kind,
                destinationAccountId: draft.destinationAccountId,
              }
            : { ...finance, kind: draft.kind },
      }
      const binding = JSON.stringify(payload)
      if (operation.current?.binding !== binding)
        operation.current = { binding, id: randomUUID() }
      const controller = new AbortController()
      const generation = getDataCacheGeneration()
      const isCurrent = () =>
        !controller.signal.aborted && generation === getDataCacheGeneration()
      request.current = controller
      setPreparing(true)
      try {
        const payout = await client.connectedBanking.payout.prepare.mutate(
          { ...payload, clientIntentId: operation.current.id },
          { signal: controller.signal },
        )
        if (!isCurrent()) return
        operation.current = null
        setRecipient(emptyRecipient)
        onDone()
        router.push({
          pathname: "/finance-connected-account/[accountId]",
          params: { accountId: payout.connectionId, payoutId: payout.id },
        } as Href)
      } catch (failure) {
        if (isCurrent())
          setError(
            failure instanceof Error
              ? failure.message
              : "The payout review is unavailable.",
          )
      } finally {
        if (request.current === controller) request.current = null
        if (isCurrent()) setPreparing(false)
      }
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Check movement details.",
      )
    }
  }
  async function confirm() {
    if (!review) return
    const attempt = review
    if (
      await command.run(
        "recordMoney",
        attempt,
        (id) => mutation.mutateAsync({ ...attempt, clientCommandId: id }),
        "Money movement recorded.",
      )
    )
      onDone()
  }
  return (
    <FinanceFormBody>
      {feedback}
      <Text className="text-xl font-bold">
        {review
          ? "Review money movement"
          : connected
            ? "Send from linked bank"
            : "Record money movement"}
      </Text>
      <Text className="text-sm text-muted-foreground">
        {connected
          ? "Send through your connected bank. Finance records the movement after the provider confirms it."
          : meanings[review?.kind ?? kind]}
      </Text>
      {error ? <StatusBanner message={error} tone="destructive" /> : null}
      {review ? (
        <>
          <Text className="text-lg font-bold">
            {financeMoneyKinds[review.kind]}
          </Text>
          <Text className="text-2xl font-bold">
            {formatFinanceMoney(review.amountMinor, book.currencyCode)}
          </Text>
          <View className="gap-3 border-y border-border py-4">
            <Text>
              {review.kind === "TRANSFER" ? "From" : "Account"}:{" "}
              {accounts.find((a) => a.id === review.accountId)?.name}
            </Text>
            {review.kind === "TRANSFER" ? (
              <Text>
                To:{" "}
                {
                  accounts.find((a) => a.id === review.destinationAccountId)
                    ?.name
                }
              </Text>
            ) : null}
            <Text>{review.description}</Text>
            <Text>
              {review.effectiveAt.toISOString().slice(0, 10)} UTC
              {review.kind === "OPENING_BALANCE" ? " · Bookkeeping start" : ""}
            </Text>
          </View>
          <ActionButton
            disabled={!canSubmit}
            isLoading={command.pending}
            onPress={() => void confirm()}
          >
            Confirm and record
          </ActionButton>
          <ActionButton
            variant="outline"
            disabled={command.pending}
            onPress={() => setReview(null)}
          >
            Back to details
          </ActionButton>
        </>
      ) : (
        <>
          <Text className="text-sm font-semibold">What happened?</Text>
          {(Object.keys(financeMoneyKinds) as FinanceMoneyKind[]).map(
            (value) => (
              <Choice
                key={value}
                selected={value === kind}
                label={financeMoneyKinds[value]}
                disabled={preparing}
                onPress={() => {
                  setKind(value)
                  setRecipient(emptyRecipient)
                }}
              />
            ),
          )}
          <Text className="text-sm font-semibold">
            {kind === "TRANSFER" ? "From account" : "Account"}
          </Text>
          {accounts.map((account) => (
            <Choice
              key={account.id}
              selected={account.id === accountId}
              label={account.name}
              disabled={preparing}
              onPress={() => {
                setAccountId(account.id)
                setRecipient(emptyRecipient)
              }}
            />
          ))}
          {kind === "TRANSFER" ? (
            <>
              <Text className="text-sm font-semibold">To account</Text>
              {accounts
                .filter(
                  (a) =>
                    a.id !== accountId && (!connected || a.purpose === "BANK"),
                )
                .map((account) => (
                  <Choice
                    key={account.id}
                    selected={account.id === destinationAccountId}
                    label={account.name}
                    disabled={preparing}
                    onPress={() => {
                      setDestinationAccountId(account.id)
                      setRecipient(emptyRecipient)
                    }}
                  />
                ))}
            </>
          ) : null}
          {linkedSource && !linkedSource.canSend ? (
            <StatusBanner message="Sending is unavailable for this connected account." />
          ) : null}
          {outgoing && sources.isError ? (
            <StatusBanner
              message="Connected account links could not be checked."
              actionLabel="Retry"
              onActionPress={() => void sources.refetch()}
            />
          ) : null}
          {needsDestination ? (
            <StatusBanner message="Choose a destination with saved bank details." />
          ) : connected ? (
            <FinanceConnectedMoneyRecipient
              key={JSON.stringify([
                linkedSource.connectionId,
                linkedSource.connectionVersion,
                kind,
                destinationAccountId,
              ])}
              connectionId={linkedSource.connectionId}
              connectionVersion={linkedSource.connectionVersion}
              recipient={recipient}
              onChange={setRecipient}
              savedBankName={savedBankName}
              savedAccountNumber={savedAccountNumber}
              disabled={preparing || !canSubmit}
            />
          ) : null}
          <MoneyField
            currencyCode={book.currencyCode}
            label="Amount"
            value={amount}
            onChangeValue={setAmount}
            editable={!preparing}
          />
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            maxLength={500}
            editable={!preparing}
            multiline
          />
          {kind === "OPENING_BALANCE" ? (
            <Text>
              Bookkeeping start:{" "}
              {new Date(book.startsAt).toISOString().slice(0, 10)} UTC
            </Text>
          ) : !linkedSource ? (
            <FormField
              label="Date (YYYY-MM-DD, UTC)"
              value={date}
              onChangeText={setDate}
              maxLength={10}
            />
          ) : null}
          <ActionButton
            disabled={
              !canSubmit ||
              accounts.length === 0 ||
              preparing ||
              (outgoing && !sourcesReady) ||
              needsDestination ||
              (linkedSource != null && !linkedSource.canSend)
            }
            isLoading={preparing}
            onPress={() => void prepare()}
          >
            {connected ? "Review payout" : "Review movement"}
          </ActionButton>
          <ActionButton
            variant="outline"
            disabled={command.pending || preparing}
            onPress={onBack}
          >
            Back to accounts
          </ActionButton>
        </>
      )}
    </FinanceFormBody>
  )
}
function Choice({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string
  selected: boolean
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      haptic
      className={`rounded-xl border px-4 py-3 ${selected ? "border-primary bg-accent" : "border-border"}`}
      onPress={onPress}
    >
      <Text className="text-base">{label}</Text>
    </Pressable>
  )
}
