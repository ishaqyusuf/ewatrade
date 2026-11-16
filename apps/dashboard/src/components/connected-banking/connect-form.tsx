"use client"
import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { getDataCacheGeneration, useTRPCClient } from "@/trpc/client"
import { Button, ControlField, Input, SubmitButton, cn } from "@ewatrade/ui"
import {
  LockIcon,
  ServerStack01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { motion, useReducedMotion } from "framer-motion"
import { useEffect, useId, useRef, useState } from "react"
import {
  type BankConnection,
  type BankEnvironment,
  type BankProvider,
  type ConnectFailure,
  type CredentialDraft,
  type CredentialErrors,
  PROVIDERS,
  balanceView,
  connectFailure,
  credentialsInput,
  emptyDraft,
  maskedNumber,
  monnifyKeyEnvironment,
  validateCredentials,
} from "./connected-banking-model"
import {
  DetailRows,
  KindBadge,
  Notice,
  PreviewBadge,
  ProviderTile,
} from "./connected-banking-parts"
import { AllowlistAddress } from "./copy-message"
import { SecretInput } from "./secret-input"
import { useInvalidateConnectedBanking } from "./use-connected-banking"

type Mode =
  | { kind: "connect" }
  | { kind: "replace"; connection: BankConnection }

/**
 * Connect an existing Kuda Business account or Monnify wallet, or replace a
 * connection's keys. Keys live only in this form's memory: they go to the
 * API once, are cleared after every attempt and are never logged or stored.
 */
export function CredentialsSheet({
  provider,
  mode,
  businessName,
  isOwner,
  onBusy,
  onSetup,
  onClose,
  onView,
  onBack,
}: {
  provider: BankProvider
  mode: Mode
  businessName: string
  isOwner: boolean
  onBusy: (busy: boolean) => void
  onSetup: () => void
  onClose: () => void
  onView: (connectionId: string) => void
  onBack?: () => void
}) {
  const client = useTRPCClient()
  const invalidate = useInvalidateConnectedBanking()
  const formId = useId()
  const p = PROVIDERS[provider]
  const replacing = mode.kind === "replace"
  const [draft, setDraft] = useState<CredentialDraft>(emptyDraft)
  const [environment, setEnvironment] = useState<BankEnvironment>(
    replacing ? mode.connection.environment : "LIVE",
  )
  const [errors, setErrors] = useState<CredentialErrors>({})
  const [failure, setFailure] = useState<ConnectFailure | null>(null)
  const [connected, setConnected] = useState<BankConnection | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const submitting = useRef(false)
  useEffect(() => {
    onBusy(pending)
    return () => onBusy(false)
  }, [onBusy, pending])

  const title = replacing ? "Replace keys" : `Connect ${p.name}`
  const header = <PreviewBadge className="w-fit" />
  const set = (key: keyof CredentialDraft) => (value: string) => {
    setDraft((current) => ({ ...current, [key]: value }))
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }))
  }

  if (pending)
    return (
      <SheetFrame title={title} header={header} closeDisabled>
        <Verifying provider={provider} businessName={businessName} />
      </SheetFrame>
    )

  if (connected && !replacing)
    return (
      <SheetFrame
        title={title}
        header={header}
        footer={
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              Done
            </Button>
            <Button type="button" onClick={() => onView(connected.id)}>
              View account
            </Button>
          </>
        }
      >
        <ConnectedSummary connection={connected} />
      </SheetFrame>
    )

  if (connected && replacing)
    return (
      <SheetFrame
        title={title}
        header={header}
        back={
          onBack ? { label: "Back to account", onClick: onBack } : undefined
        }
        footer={
          <Button type="button" onClick={() => onView(connected.id)}>
            Done
          </Button>
        }
      >
        <output className="grid justify-items-center gap-2 py-6 text-center">
          <SuccessTick />
          <b className="text-base font-semibold">Keys replaced</b>
          <small className="text-sm text-muted-foreground">
            EwaTrade checked the account again.
          </small>
        </output>
      </SheetFrame>
    )

  const setupLink = replacing ? null : (
    <Button
      type="button"
      variant="link"
      className="mr-auto h-auto px-0"
      onClick={onSetup}
    >
      Need to set up first?
    </Button>
  )

  if (!isOwner)
    return (
      <SheetFrame
        title={title}
        header={header}
        back={
          onBack ? { label: "Back to account", onClick: onBack } : undefined
        }
        footer={
          <>
            {setupLink}
            <Button type="button" variant="outline" onClick={onClose}>
              Close
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <ProviderHead provider={provider} />
          <Notice icon={LockIcon}>
            <b className="font-medium">
              Only the business owner can{" "}
              {replacing ? "replace keys" : "connect a business account"}.
            </b>{" "}
            You can see connected balances once it's set up.
          </Notice>
        </div>
      </SheetFrame>
    )

  async function submit() {
    if (submitting.current) return
    const nextErrors = validateCredentials(provider, draft)
    setErrors(nextErrors)
    setFailure(null)
    setRequestError(null)
    if (Object.values(nextErrors).some(Boolean)) {
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(
            `#${CSS.escape(formId)} [aria-invalid="true"]`,
          )
          ?.focus(),
      )
      return
    }
    // A Monnify key from the other mode is caught here, without a provider call.
    const keyEnvironment =
      provider === "MONNIFY" ? monnifyKeyEnvironment(draft.apiKey) : null
    if (keyEnvironment && keyEnvironment !== environment) {
      setFailure(connectFailure(provider, "ENVIRONMENT_MISMATCH", ""))
      return
    }
    const input = {
      provider,
      environment,
      credentials: credentialsInput(provider, draft),
    }
    const generation = getDataCacheGeneration()
    submitting.current = true
    setPending(true)
    setDraft((current) => ({ ...current, apiKey: "", secretKey: "" }))
    // A direct RPC keeps credential variables out of the shared mutation cache.
    try {
      const result =
        mode.kind === "replace"
          ? await client.connectedBanking.replaceCredentials.mutate({
              ...input,
              connectionId: mode.connection.id,
            })
          : await client.connectedBanking.connect.mutate(input)
      if (generation !== getDataCacheGeneration()) return
      if (result.outcome === "CONNECTED") setConnected(result.connection)
      else setFailure(connectFailure(provider, result.code, result.message))
    } catch (error) {
      if (generation === getDataCacheGeneration())
        setRequestError(
          error instanceof Error
            ? error.message
            : "The account could not be verified. Try again shortly.",
        )
    } finally {
      submitting.current = false
      setPending(false)
      if (generation === getDataCacheGeneration()) void invalidate()
    }
  }

  const tried = Boolean(failure || requestError)
  return (
    <SheetFrame
      title={title}
      header={header}
      back={onBack ? { label: "Back to account", onClick: onBack } : undefined}
      footer={
        <>
          {setupLink}
          <Button
            type="button"
            variant="ghost"
            onClick={replacing && onBack ? onBack : onClose}
          >
            Cancel
          </Button>
          <SubmitButton type="submit" form={formId} isSubmitting={pending}>
            {tried
              ? "Try again"
              : replacing
                ? "Replace keys"
                : "Connect account"}
          </SubmitButton>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        autoComplete="off"
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <ProviderHead provider={provider} />
        {replacing ? (
          <p className="text-sm text-muted-foreground">
            {provider === "KUDA"
              ? "Generate a new key in Kuda first. The old key stops working as soon as Kuda makes a new one. Enter the account details again so EwaTrade can check it's the same account."
              : "Copy the current keys from Developer › API Keys & Contracts. EwaTrade checks they belong to the same wallet."}
          </p>
        ) : null}
        {failure ? (
          <Notice tone={failure.tone} role="alert">
            <b className="font-medium">{failure.title}.</b> {failure.body}
          </Notice>
        ) : null}
        {requestError ? (
          <FormFeedback appearance="dashboard">{requestError}</FormFeedback>
        ) : null}
        {provider === "KUDA" ? (
          <>
            <ControlField label="Business email" error={errors.email}>
              <Input
                type="email"
                autoComplete="off"
                value={draft.email}
                placeholder="The email you use for Kuda Business"
                onChange={(event) => set("email")(event.target.value)}
              />
            </ControlField>
            <ControlField
              label={replacing ? "New API key" : "API key"}
              description="EwaTrade encrypts it and never shows it again."
              error={errors.apiKey}
            >
              <SecretInput
                label="API key"
                value={draft.apiKey}
                placeholder="Paste from Business API › API Keys"
                onChange={set("apiKey")}
              />
            </ControlField>
            <ControlField
              label="Main account number"
              description="The 10-digit number of your Kuda Business main account."
              error={errors.mainAccountNumber}
            >
              <Input
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
                value={draft.mainAccountNumber}
                placeholder="10 digits"
                className="font-mono tabular-nums"
                onChange={(event) =>
                  set("mainAccountNumber")(
                    event.target.value.replace(/\s/g, ""),
                  )
                }
              />
            </ControlField>
          </>
        ) : (
          <>
            <ControlField label="API key" error={errors.apiKey}>
              <SecretInput
                label="API key"
                value={draft.apiKey}
                placeholder="MK_PROD_…"
                onChange={set("apiKey")}
              />
            </ControlField>
            <ControlField label="Secret key" error={errors.secretKey}>
              <SecretInput
                label="secret key"
                value={draft.secretKey}
                placeholder="Paste your secret key"
                onChange={set("secretKey")}
              />
            </ControlField>
            <div className="grid gap-5 sm:grid-cols-2">
              <ControlField label="Contract code" error={errors.contractCode}>
                <Input
                  autoComplete="off"
                  value={draft.contractCode}
                  placeholder="From API Keys & Contracts"
                  className="font-mono"
                  onChange={(event) => set("contractCode")(event.target.value)}
                />
              </ControlField>
              <ControlField
                label="Wallet account number"
                error={errors.walletAccountNumber}
              >
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={10}
                  value={draft.walletAccountNumber}
                  placeholder="10 digits"
                  className="font-mono tabular-nums"
                  onChange={(event) =>
                    set("walletAccountNumber")(
                      event.target.value.replace(/\s/g, ""),
                    )
                  }
                />
              </ControlField>
            </div>
          </>
        )}
        {replacing ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Environment:</span>{" "}
            {environment === "LIVE" ? "Live" : "Test"}
          </p>
        ) : (
          <EnvironmentChoice
            provider={provider}
            value={environment}
            onChange={(next) => {
              setEnvironment(next)
              if (failure?.title === "Wrong environment") setFailure(null)
            }}
          />
        )}
        {provider === "MONNIFY" ? (
          <div className="grid gap-2 rounded-lg border border-border p-3 text-sm">
            <span className="flex items-center gap-2 text-muted-foreground">
              <HugeiconsIcon
                icon={ServerStack01Icon}
                className="size-4"
                aria-hidden="true"
              />
              Live transfers need EwaTrade's server address on your Monnify
              allowlist.
            </span>
            <AllowlistAddress />
          </div>
        ) : null}
        <p className="flex gap-2 text-xs text-muted-foreground">
          <HugeiconsIcon
            icon={LockIcon}
            className="size-3.5 shrink-0"
            aria-hidden="true"
          />
          Only the business owner can connect, replace or disconnect keys.
        </p>
        <p className="text-sm text-muted-foreground">
          EwaTrade reads your balance and activity. It doesn't move money in
          this preview.
        </p>
      </form>
    </SheetFrame>
  )
}

function ProviderHead({ provider }: { provider: BankProvider }) {
  const p = PROVIDERS[provider]
  return (
    <div className="flex items-center gap-3">
      <ProviderTile provider={provider} />
      <span className="grid min-w-0 flex-1">
        <b className="font-semibold">{p.name}</b>
        <small className="text-sm text-muted-foreground">{p.what}</small>
      </span>
      <KindBadge provider={provider} />
    </div>
  )
}

function EnvironmentChoice({
  provider,
  value,
  onChange,
}: {
  provider: BankProvider
  value: BankEnvironment
  onChange: (value: BankEnvironment) => void
}) {
  const p = PROVIDERS[provider]
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">Environment</legend>
      <div className="flex w-fit rounded-lg border border-border p-0.5">
        {(
          [
            ["TEST", provider === "KUDA" ? "Test" : "Test (sandbox)"],
            ["LIVE", "Live"],
          ] as const
        ).map(([option, label]) => (
          <Button
            key={option}
            type="button"
            size="sm"
            variant={value === option ? "secondary" : "ghost"}
            aria-pressed={value === option}
            className={cn(value === option && "shadow-sm")}
            onClick={() => onChange(option)}
          >
            {label}
          </Button>
        ))}
      </div>
      <span className="text-sm text-muted-foreground">
        {value === "LIVE"
          ? `Real money. Use the key ${p.short} generated in live mode.`
          : "Practice only. Balances and transfers aren't real."}
      </span>
    </fieldset>
  )
}

function Verifying({
  provider,
  businessName,
}: {
  provider: BankProvider
  businessName: string
}) {
  const reduce = useReducedMotion()
  const p = PROVIDERS[provider]
  const lines =
    provider === "KUDA"
      ? [
          "Checking the API key",
          "Reading your main account",
          `Matching it to ${businessName}`,
        ]
      : [
          "Checking the API key and secret key",
          "Reading your wallet",
          `Matching it to ${businessName}`,
        ]
  return (
    <output
      aria-live="polite"
      className="grid justify-items-center gap-3 py-8 text-center"
    >
      <span className="relative grid place-items-center">
        <ProviderTile provider={provider} size="lg" />
        <span
          aria-hidden="true"
          className="absolute -inset-2 rounded-2xl border-2 border-primary/30 border-t-primary motion-safe:animate-spin"
        />
      </span>
      <b className="mt-2 text-base font-semibold">Verifying with {p.short}…</b>
      <ul className="grid gap-1.5 text-sm text-muted-foreground">
        {lines.map((line, index) => (
          <motion.li
            key={line}
            className="flex items-center gap-2"
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: reduce ? 0 : index * 0.52, duration: 0.2 }}
          >
            <HugeiconsIcon
              icon={Tick02Icon}
              className="size-3.5 text-primary"
              aria-hidden="true"
            />
            {line}
          </motion.li>
        ))}
      </ul>
      <small className="text-xs text-muted-foreground">
        Nothing moves. EwaTrade only reads.
      </small>
    </output>
  )
}

function SuccessTick() {
  return (
    <span className="grid size-11 place-items-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
      <HugeiconsIcon icon={Tick02Icon} className="size-5" aria-hidden="true" />
    </span>
  )
}

function ConnectedSummary({ connection }: { connection: BankConnection }) {
  const p = PROVIDERS[connection.provider]
  const balance = balanceView(connection)
  return (
    <div className="grid gap-4">
      <output className="grid justify-items-center gap-1.5 py-4 text-center">
        <SuccessTick />
        <b className="mt-1 text-base font-semibold">{p.name} connected</b>
        <small className="text-sm text-muted-foreground">
          Preview · read only for now
        </small>
      </output>
      <DetailRows
        rows={[
          [
            connection.provider === "KUDA" ? "Account name" : "Wallet",
            connection.accountName ?? "—",
          ],
          [
            p.accountLabel,
            <span key="number" className="font-mono tabular-nums">
              {maskedNumber(connection.accountNumberSuffix)}
            </span>,
          ],
          [
            p.balanceLabel,
            <span key="balance" className="tabular-nums">
              {balance.amount ?? "Not read yet"}
            </span>,
          ],
          ["Environment", connection.environment === "LIVE" ? "Live" : "Test"],
        ]}
      />
    </div>
  )
}
