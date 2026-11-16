/**
 * Connected business banking (Kuda Business bank account, Monnify wallet),
 * approved Workshop ewatrade/finance/business-banking rev f7830625 (cb-01
 * "Checklist sheet"). Pure presentation helpers: copy, setup steps, guidance,
 * validation and balance wording. Nothing here holds or logs credentials.
 */
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { formatMinorMoney } from "@ewatrade/utils/currency"

export type BankProvider = "KUDA" | "MONNIFY"
export type BankEnvironment = "TEST" | "LIVE"
export type BankConnection =
  RouterOutputs["connectedBanking"]["connections"][number]
export type BankSetupProgress =
  RouterOutputs["connectedBanking"]["setupProgress"][number]

/** URL values for the provider param; never anything secret. */
export const providerParam = { KUDA: "kuda", MONNIFY: "monnify" } as const
export const providerFromParam = (value: string | null): BankProvider | null =>
  value === "kuda" ? "KUDA" : value === "monnify" ? "MONNIFY" : null

export const KUDA_APP_URL = "https://kudabusiness.onelink.me/epwz/jceed731/"
export const KUDA_WEB_URL = "https://business.kuda.com/"
export const MONNIFY_WEB_URL = "https://app.monnify.com/"
export const MONNIFY_SUPPORT_EMAIL = "support@monnify.com"
/**
 * EwaTrade's fixed server address for Monnify's IP allowlist. Unknown until
 * the fixed egress is proven (connected banking plan); the step explains how
 * to get it instead of showing a made-up address.
 */
export const MONNIFY_ALLOWLIST_ADDRESS: string | null = null

export const PROVIDERS = {
  KUDA: {
    name: "Kuda Business",
    short: "Kuda",
    kind: "Bank account",
    what: "Connects your Kuda Business main account",
    facts: [
      "A business bank account with its own account number",
      "Balance and activity come straight from Kuda",
      "Needs a Tier 3 (Full Business) account",
    ],
    accountLabel: "Main account",
    rowLabel: "Main account",
    balanceLabel: "Available at Kuda",
    other: "MONNIFY" as BankProvider,
  },
  MONNIFY: {
    name: "Monnify",
    short: "Monnify",
    kind: "Wallet",
    what: "Connects your Monnify wallet",
    facts: [
      "A disbursement wallet inside your Monnify merchant account",
      "Customer payments can settle to another bank, so they may not raise this balance",
      "Needs a live account with transfers turned on",
    ],
    accountLabel: "Wallet account",
    rowLabel: "Wallet",
    balanceLabel: "Monnify wallet balance",
    other: "KUDA" as BankProvider,
  },
} as const

export function accessMessage(provider: BankProvider, businessName: string) {
  return provider === "KUDA"
    ? `Hello, I would like to get access to the Kuda Business API. My business is ${businessName}. I want to use it to connect my Kuda Business account to EwaTrade to manage and automate payouts.`
    : `Hello, I would like disbursements (transfers) turned on for my Monnify wallet. My business is ${businessName}. I want to connect my Monnify wallet to EwaTrade to manage and automate payouts.`
}

export type SetupArt = "store" | "tiers" | "kuda-web" | "kuda-help" | "kuda-key"
export type SetupArtMonnify =
  | "monnify-signup"
  | "monnify-compliance"
  | "monnify-keys"
export type SetupExtra =
  | "store-links"
  | "kuda-web-link"
  | "monnify-web-link"
  | "message"
  | "allowlist"

export type SetupStep = {
  /** Server step key (CONNECTED_BANKING_SETUP_STEPS). */
  key: string
  title: string
  body: string
  art?: SetupArt | SetupArtMonnify
  extra?: SetupExtra
  confirm: string
  /** Shows "I am not eligible" with reason-aware guidance. */
  notEligible?: boolean
  /** The last step opens the connect form. */
  final?: boolean
}

/**
 * Display order follows the selected design. Monnify's server order lists
 * api_keys_copied before ip_allowlisted; the design asks for the allowlist
 * first and keys last, so the keys step can hand over to the connect form.
 */
export const SETUP_STEPS: Record<BankProvider, SetupStep[]> = {
  KUDA: [
    {
      key: "registered",
      title: "Create your Kuda Business account",
      body: "Download Kuda Business on your phone and register as a Full Business. Keep your CAC number and BVN close.",
      art: "store",
      extra: "store-links",
      confirm: "I have registered",
    },
    {
      key: "tier3",
      title: "Verify your business and reach Tier 3",
      body: "In the app, upload your business documents and verify your address. Only Tier 3 (Full Business) accounts can use the Kuda API.",
      art: "tiers",
      confirm: "I'm on Tier 3",
    },
    {
      key: "web_login",
      title: "Log in to Kuda Business on the web",
      body: "On a computer, open Kuda Business and sign in with the same details.",
      art: "kuda-web",
      extra: "kuda-web-link",
      confirm: "I have logged in",
    },
    {
      key: "api_access_requested",
      title: "Ask Kuda for API access",
      body: "Open Business API in the left menu and choose Start Here. You can also email sales@kuda.com with your use case and the APIs you need.",
      art: "kuda-help",
      extra: "message",
      confirm: "I have completed this step",
      notEligible: true,
    },
    {
      key: "api_key_generated",
      title: "Generate your API key",
      body: "Once Kuda approves you, open Business API › API Keys. For a test connection, use a Test Mode key. For a live connection, use a Live Mode key. Kuda shows the key only once. Generating a new key replaces your previous key.",
      art: "kuda-key",
      confirm: "Connect your account",
      final: true,
    },
  ],
  MONNIFY: [
    {
      key: "registered",
      title: "Create your Monnify account",
      body: "Sign up with your business email. Your account starts in test mode.",
      art: "monnify-signup",
      extra: "monnify-web-link",
      confirm: "I have an account",
    },
    {
      key: "compliance_approved",
      title: "Complete compliance and go live",
      body: "In Settings, add your business profile, bank account and team, then upload your KYC documents. Monnify reviews them before live mode turns on.",
      art: "monnify-compliance",
      confirm: "My account is live",
    },
    {
      key: "disbursement_enabled",
      title: "Ask Monnify to turn on transfers",
      body: "Your wallet can only send money after Monnify enables disbursements. Request it in your dashboard, or email Monnify with this message.",
      extra: "message",
      confirm: "I have completed this step",
      notEligible: true,
    },
    {
      key: "ip_allowlisted",
      title: "Allow EwaTrade's server",
      body: "In live mode, Monnify only accepts transfers from approved server addresses. Email support@monnify.com with your business name, contract code and this address.",
      extra: "allowlist",
      confirm: "I have sent it",
    },
    {
      key: "api_keys_copied",
      title: "Copy your keys",
      body: "Open Developer › API Keys & Contracts and copy your API key, secret key and contract code. Your wallet account number is on the Wallet page.",
      art: "monnify-keys",
      confirm: "Connect your account",
      final: true,
    },
  ],
}

/** Index of the first step not yet done; equals the step count when all are. */
export function currentStepIndex(
  provider: BankProvider,
  completed: readonly string[],
) {
  const done = new Set(completed)
  const index = SETUP_STEPS[provider].findIndex((step) => !done.has(step.key))
  return index === -1 ? SETUP_STEPS[provider].length : index
}

export const REASON_CHIPS: Record<BankProvider, string[]> = {
  KUDA: [
    "My account is on Tier 2",
    "They need my CAC status report",
    "Partnerships aren't supported",
    "It's still under review",
  ],
  MONNIFY: [
    "My account isn't live yet",
    "They need our server IP",
    "It's still under review",
    "My business type isn't supported",
  ],
}

export type NotEligibleGuide = {
  title: string
  list: string[]
  /** The business can't use this provider: offer the other one or manual details. */
  alternative?: boolean
  /** Step index to go back to. */
  back?: number
}

/** Matched on the owner's own words; the reason itself is never sent anywhere else. */
export function notEligibleGuide(
  provider: BankProvider,
  reason: string,
): NotEligibleGuide | null {
  const r = reason.toLowerCase()
  if (r.trim().length < 3) return null
  if (provider === "KUDA") {
    if (
      /partner|ngo|charit|non.?profit|trust|club|unregistered|not support|type|industry|crypto/.test(
        r,
      )
    )
      return {
        title: "Kuda can't offer the API to this business yet",
        list: [
          "Kuda doesn't support charities, partnerships, trusts or unregistered businesses on its API.",
          "You can still connect a Monnify wallet, or add bank details and confirm payments yourself.",
        ],
        alternative: true,
      }
    if (/tier|address|okhi|verif|upgrade|full business/.test(r))
      return {
        title: "Finish Tier 3 in the Kuda Business app",
        list: [
          "Open the app and complete address verification. Kuda now does it in the app.",
          "Upload any business documents Kuda still needs.",
          "Tier 3 needs both: approved documents and a verified address.",
        ],
        back: 1,
      }
    if (/cac|status report|document|memorandum|certificate|incorporat/.test(r))
      return {
        title: "Send your CAC documents in the app",
        list: [
          "Upload a current CAC status report and the documents for your business type.",
          "Use the app or dashboard. Kuda doesn't accept documents by email or chat.",
          "Names must match your CAC records.",
        ],
        back: 1,
      }
    if (/website|web site|app |ssl|online/.test(r))
      return {
        title: "Show Kuda your business website",
        list: [
          "Your EwaTrade store link is your business website.",
          "Reply in Help with the link.",
        ],
        back: 3,
      }
    if (/review|pending|wait|week|form|due diligence|more info/.test(r))
      return {
        title: "Wait for Kuda's review",
        list: [
          "Fill in the due diligence form if Kuda sent one.",
          "Their compliance review usually takes about a week.",
          "Come back here when they reply. Your progress is saved.",
        ],
        back: 3,
      }
    return {
      title: "Ask Kuda what's missing",
      list: [
        "Reply in Help and ask which requirement you haven't met.",
        "The usual gaps are Tier 3, a CAC status report or a business website.",
      ],
      back: 1,
    }
  }
  if (/not live|test mode|go live|activat|kyc|document|compliance/.test(r))
    return {
      title: "Finish going live first",
      list: [
        "Complete every section in Settings and upload your KYC documents.",
        "If you're still pending after 2 working days, email Monnify with Activation Help as the subject.",
      ],
      back: 1,
    }
  if (/ip|server|whitelist|allowlist/.test(r))
    return {
      title: "Send EwaTrade's server address",
      list: [
        `Email ${MONNIFY_SUPPORT_EMAIL} with your business name, contract code and EwaTrade's server address.`,
      ],
      back: 3,
    }
  if (/review|pending|wait|week/.test(r))
    return {
      title: "Wait for Monnify's reply",
      list: [
        "Monnify replies by email with any setup questions.",
        "Come back here when transfers are on. Your progress is saved.",
      ],
      back: 2,
    }
  if (/not support|type|industry|eligible/.test(r))
    return {
      title: "Monnify can't turn on transfers for this business",
      list: [
        "You can still connect Kuda Business, or add bank details and confirm payments yourself.",
      ],
      alternative: true,
    }
  return {
    title: "Ask Monnify what's missing",
    list: [
      "Reply to Monnify and ask which requirement you haven't met.",
      "The usual gaps are going live and an approved server address.",
    ],
    back: 1,
  }
}

/* ---------- Connect form ---------- */

export type CredentialDraft = {
  email: string
  apiKey: string
  mainAccountNumber: string
  secretKey: string
  contractCode: string
  walletAccountNumber: string
}
export const emptyDraft: CredentialDraft = {
  email: "",
  apiKey: "",
  mainAccountNumber: "",
  secretKey: "",
  contractCode: "",
  walletAccountNumber: "",
}

export type CredentialErrors = Partial<Record<keyof CredentialDraft, string>>

/** Mirrors the server schema; the server stays the authority. */
export function validateCredentials(
  provider: BankProvider,
  draft: CredentialDraft,
): CredentialErrors {
  const errors: CredentialErrors = {}
  const accountNumber = (value: string, empty: string) =>
    !value.trim()
      ? empty
      : /^\d{10}$/.test(value.trim())
        ? null
        : "Account numbers have 10 digits."
  const secret = (value: string, empty: string, short: string) =>
    !value.trim()
      ? empty
      : /\s/.test(value.trim())
        ? "Remove spaces from this value."
        : value.trim().length < 8
          ? short
          : null
  if (provider === "KUDA") {
    const email = draft.email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))
      errors.email = email
        ? "Enter the full email you use for Kuda Business, like name@business.ng."
        : "Enter the email you use for Kuda Business."
    const key = secret(
      draft.apiKey,
      "Paste your API key from Business API › API Keys.",
      "This looks short. Paste the whole key Kuda showed you.",
    )
    if (key) errors.apiKey = key
    const account = accountNumber(
      draft.mainAccountNumber,
      "Enter your Kuda Business account number.",
    )
    if (account) errors.mainAccountNumber = account
    return errors
  }
  const apiKey = draft.apiKey.trim()
  if (!/^MK_(PROD|TEST)_\w{6,}$/.test(apiKey))
    errors.apiKey = apiKey
      ? "Monnify API keys start with MK_PROD_ or MK_TEST_."
      : "Paste your API key."
  const secretKey = secret(
    draft.secretKey,
    "Paste your secret key.",
    "This looks short. Paste the whole secret key.",
  )
  if (secretKey) errors.secretKey = secretKey
  const code = draft.contractCode.trim()
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(code))
    errors.contractCode = code
      ? "Copy the contract code exactly as Monnify shows it."
      : "Enter your contract code."
  const wallet = accountNumber(
    draft.walletAccountNumber,
    "Enter your wallet account number.",
  )
  if (wallet)
    errors.walletAccountNumber = wallet.startsWith("Account")
      ? "Wallet account numbers have 10 digits."
      : wallet
  return errors
}

/** A Monnify key from the other mode is caught before any provider call. */
export function monnifyKeyEnvironment(apiKey: string): BankEnvironment | null {
  if (apiKey.trim().startsWith("MK_PROD_")) return "LIVE"
  if (apiKey.trim().startsWith("MK_TEST_")) return "TEST"
  return null
}

export function credentialsInput(
  provider: BankProvider,
  draft: CredentialDraft,
) {
  return provider === "KUDA"
    ? {
        provider: "KUDA" as const,
        email: draft.email.trim(),
        apiKey: draft.apiKey.trim(),
        mainAccountNumber: draft.mainAccountNumber.trim(),
      }
    : {
        provider: "MONNIFY" as const,
        apiKey: draft.apiKey.trim(),
        secretKey: draft.secretKey.trim(),
        contractCode: draft.contractCode.trim(),
        walletAccountNumber: draft.walletAccountNumber.trim(),
      }
}

export type ConnectFailure = {
  title: string
  body: string
  tone: "bad" | "warn"
}

/** Safe provider failure codes from `connect`/`replaceCredentials` → design copy. */
export function connectFailure(
  provider: BankProvider,
  code: string,
  fallback: string,
): ConnectFailure {
  const p = PROVIDERS[provider]
  switch (code) {
    case "UNAUTHORIZED":
      return {
        title:
          provider === "KUDA"
            ? "Kuda didn't accept this API key"
            : "Monnify didn't accept these keys",
        body:
          provider === "KUDA"
            ? "Check you copied the whole key from Business API › API Keys. If you left that page, generate a new key — the old one stops working."
            : "Check the API key and secret key are a pair from Developer › API Keys & Contracts.",
        tone: "bad",
      }
    case "SOURCE_ALREADY_CONNECTED":
      return {
        title:
          provider === "KUDA"
            ? "This Kuda account is connected to another business"
            : "This Monnify wallet is connected to another business",
        body: `One ${p.short} ${provider === "KUDA" ? "account" : "wallet"} can belong to one EwaTrade business. Disconnect it there first, or contact EwaTrade support.`,
        tone: "bad",
      }
    case "ENVIRONMENT_MISMATCH":
      return {
        title: "Wrong environment",
        body:
          provider === "KUDA"
            ? "This key was generated in a different mode from the one you chose. Choose the other environment, or generate a key while Kuda shows Live Mode."
            : "These keys are for a different mode from the one you chose. Choose the other environment, or copy the keys for this one.",
        tone: "warn",
      }
    case "PROVIDER_UNAVAILABLE":
    case "PROVIDER_TIMEOUT":
      return {
        title: `${p.short} isn't responding`,
        body: "Try again in a few minutes.",
        tone: "warn",
      }
    case "IP_NOT_ALLOWLISTED":
      return {
        title: "Monnify blocked EwaTrade's server",
        body: `Live transfers only work from approved addresses. Email ${MONNIFY_SUPPORT_EMAIL} with your business name, contract code and EwaTrade's server address, then try again.`,
        tone: "warn",
      }
    case "SOURCE_OWNERSHIP_UNPROVEN":
      return {
        title: "Kuda can't confirm this account yet",
        body: "EwaTrade needs a transaction in this account's history to confirm it belongs to the key. If you're connecting in Test Mode, ask Kuda for a test account with activity.",
        tone: "warn",
      }
    case "SOURCE_ACCOUNT_MISMATCH":
      return {
        title: "This account number doesn't match the key",
        body: "Check the main account number in the Kuda Business app. It must be the account this API key belongs to.",
        tone: "bad",
      }
    case "WALLET_NOT_OWNED":
      return {
        title: "This wallet doesn't belong to these keys",
        body: "Copy the wallet account number from the Wallet page of the same Monnify account.",
        tone: "bad",
      }
    default:
      return {
        title: `${p.short} couldn't verify this`,
        body: fallback,
        tone: "bad",
      }
  }
}

/* ---------- Connected accounts ---------- */

export function maskedNumber(suffix: string | null) {
  return suffix ? `•••• ${suffix}` : "••••"
}

export type StatusTone = "ok" | "info" | "warn" | "bad" | "muted"

/** Status badge for a connection, balance freshness included. */
export function connectionStatus(connection: BankConnection): {
  label: string
  tone: StatusTone
} {
  switch (connection.status) {
    case "PENDING_VERIFICATION":
      return { label: "Checking with provider", tone: "info" }
    case "FAILED":
      return { label: "Not verified", tone: "bad" }
    case "PAUSED":
      return { label: "Paused", tone: "muted" }
    case "DISCONNECTED":
      return { label: "Disconnected", tone: "muted" }
    default:
      if (connection.balance.state === "UNAVAILABLE")
        return { label: "Balance unavailable", tone: "bad" }
      if (connection.balance.state === "STALE")
        return { label: "Balance out of date", tone: "warn" }
      return { label: "Connected", tone: "ok" }
  }
}

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
})
const dayTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

function sameDay(a: Date, b: Date) {
  return a.toDateString() === b.toDateString()
}

export function formatReadTime(value: Date | string, now = new Date()) {
  const date = new Date(value)
  return sameDay(date, now)
    ? timeFormat.format(date)
    : dayTimeFormat.format(date)
}
export const formatDay = (value: Date | string) =>
  dayFormat.format(new Date(value))

/**
 * The provider-reported balance only. Missing values stay unavailable; the
 * recorded ledger balance is never shown in their place.
 */
export function balanceView(connection: BankConnection) {
  const p = PROVIDERS[connection.provider]
  const { balance } = connection
  const amount =
    balance.availableMinor === null
      ? null
      : formatMinorMoney(Number(balance.availableMinor), balance.currencyCode)
  const read = balance.fetchedAt ? formatReadTime(balance.fetchedAt) : null
  if (connection.status === "PENDING_VERIFICATION")
    return {
      label: p.balanceLabel,
      amount: null,
      note: `Shown once ${p.short} confirms the account`,
      tone: "muted" as const,
    }
  if (connection.status === "FAILED")
    return {
      label: p.balanceLabel,
      amount: null,
      note: `${p.short} didn't confirm this account`,
      tone: "muted" as const,
    }
  if (connection.status === "PAUSED")
    return {
      label: p.balanceLabel,
      amount,
      note: read ? `Paused · last read ${read}` : "Paused",
      tone: "muted" as const,
    }
  if (balance.state === "UNAVAILABLE" || amount === null)
    return {
      label: p.balanceLabel,
      amount: null,
      note: `${p.short} hasn't returned a balance yet`,
      tone: "muted" as const,
    }
  if (balance.state === "STALE")
    return {
      label: p.balanceLabel,
      amount,
      note: read ? `Last verified ${read}` : "Out of date",
      tone: "warn" as const,
    }
  return {
    label: p.balanceLabel,
    amount,
    note: `Updated ${read} · from ${p.short}`,
    tone: "ok" as const,
  }
}
