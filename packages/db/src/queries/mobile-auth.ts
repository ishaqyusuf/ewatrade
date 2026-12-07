import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto"
import {
  type BusinessOperatingModel,
  type OperatingCurrencyCode,
  normalizeOperatingCurrencyCode,
} from "@ewatrade/utils"
import { readBusinessOnboardingFactsFromStoreMetadata } from "@ewatrade/utils/business-profiles"
import {
  currentEffectiveLegalPublication,
  resolveLegalSignupChoice,
} from "@ewatrade/utils/legal-approval"
import { managedQaDomainEnabled } from "@ewatrade/utils/qa-policy-server"
import type { Prisma } from "../../generated/prisma/client"
import { AccountAgeBand, MembershipRole } from "../../generated/prisma/enums"
import { recordLegalAcceptance } from "./account-privacy"
import { isAccountPrivacyAccessBlocked } from "./account-privacy-access"
import { canonicalBusinessCountryCode } from "./business-country"
import { isLegalSignupSessionBlocked } from "./legal-session-access"
import { shouldUseFixedMobileOwnerOtp } from "./mobile-otp-development-policy"
import {
  type MobileAuthMode,
  buildMobileOtpIdentifier,
} from "./mobile-otp-identifier"
import {
  OnboardingContinuationError,
  consumeApprovedOnboarding,
  readApprovedOnboarding,
} from "./onboarding-continuation"
import {
  type OwnerBusinessSummary,
  createOwnerSignupBusiness,
} from "./owner-businesses"
import { getCustomerAccountAgeStatus } from "./store-conversation-age-authority"
import type { DbClient } from "./types"

export type { MobileAuthMode } from "./mobile-otp-identifier"

export class MobileAccountNotFoundError extends Error {
  constructor() {
    super("No account was found. Create an account first.")
    this.name = "MobileAccountNotFoundError"
  }
}

export type MobileAuthTenantSummary = OwnerBusinessSummary & {
  setupPending?: boolean
  staffAccessMode?: "LEGACY" | "SCOPED"
  catalogEditor?: boolean
}

export type MobileAccessProfile = {
  setupPending?: boolean
  hasBusinessAccess: boolean
  hasCustomerHistory: boolean
  /** Follows at least one shop (shop codes): shoppers open in Shopping. */
  hasShops?: boolean
}

export async function isMobilePasswordEmailVerified(
  db: DbClient,
  email: string,
) {
  const user = await db.user.findUnique({
    where: { email },
    select: { emailVerified: true },
  })
  return user?.emailVerified === true
}

export async function hasMobileAuthMembership(
  db: DbClient,
  where: Prisma.MembershipWhereInput,
) {
  return Boolean(await db.membership.findFirst({ where, select: { id: true } }))
}

export type MobileAuthSessionResult = {
  accessProfile: MobileAccessProfile
  expiresAt: Date
  profile: {
    businessId: string | null
    businessName: string | null
    /** The business's country for pickers; null when none is recorded. */
    countryCode: string | null
    currencyCode: string
    email: string
    id: string
    name: string
    role: string
    staffAccessMode?: "LEGACY" | "SCOPED"
    catalogEditor?: boolean
    status: string
  }
  tenant: MobileAuthTenantSummary | null
  token: string
}

export type MobileOwnerOtpResult = {
  deliverySuppressed?: true
  previewQaCode?: string
  code: string
  email: string
  expiresAt: Date
}

/** Internal transport proof; public mobile inputs never select a credential purpose. */
export type MobileOwnerCredentialContext = {
  kind: "whatsapp_onboarding"
  phoneNumberId: string
  senderId: string
}

function credentialContextDigest(context: MobileOwnerCredentialContext) {
  if (
    context.kind !== "whatsapp_onboarding" ||
    !/^\d{1,32}$/.test(context.phoneNumberId) ||
    !/^[1-9]\d{7,14}$/.test(context.senderId)
  )
    throw new Error("The verification context is invalid.")
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  return createHmac("sha256", secret)
    .update(
      `whatsapp-onboarding:v1:${context.phoneNumberId}:${context.senderId}`,
    )
    .digest("hex")
}

/** A WhatsApp email code cannot consume an app login code or another sender's code. */
export function buildOwnerCredentialIdentifier(
  input: { email: string; mode: MobileAuthMode },
  context?: MobileOwnerCredentialContext,
) {
  if (!context) return buildMobileOtpIdentifier(input)
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  const subject = createHmac("sha256", secret)
    .update(
      `${credentialContextDigest(context)}:${input.email.trim().toLowerCase()}`,
    )
    .digest("hex")
  return `whatsapp-onboarding:${input.mode}:${subject}`
}

function hashOwnerCredential(
  code: string,
  input: { email: string; mode: MobileAuthMode },
  context?: MobileOwnerCredentialContext,
) {
  if (!context) return hashOtp(code)
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  return createHmac("sha256", secret)
    .update(`${buildOwnerCredentialIdentifier(input, context)}:${code}`)
    .digest("hex")
}

export type MobileGoogleIdentityInput = {
  accessToken?: string
  ageBand?: AccountAgeBand
  acceptedTerms?: true
  acknowledgedPrivacyNotice?: true
  addressLine1?: string | null
  businessProfileKey?: string | null
  businessProfileVersion?: 1 | null
  requestedSlug?: string
  businessName?: string | null
  city?: string | null
  countryCode?: string | null
  region?: string | null
  currencyCode?: OperatingCurrencyCode | null
  email: string
  idToken?: string | null
  image?: string | null
  legalVersion?: string
  mode: MobileAuthMode
  name?: string | null
  operatingModel?: BusinessOperatingModel | null
  orderChannels?: string[] | null
  otherBusinessDescription?: string | null
  phone?: string | null
  providerAccountId: string
  teamSize?: string | null
}

async function requireMobileApprovedSignup(
  db: DbClient,
  input: {
    mode: MobileAuthMode
    accessToken?: string
    email: string
    requestedSlug?: string
    businessName?: string | null
  },
) {
  // Business sign-up is open; early-access approval is no longer required.
  // A setup-email token, when present, must still match its approval.
  if (input.mode !== "sign_up" || !input.accessToken) return
  const { data } = await readApprovedOnboarding(db, input.accessToken)
  if (
    data.email.toLowerCase() !== input.email.trim().toLowerCase() ||
    data.companyName?.trim().toLowerCase() !==
      input.businessName?.trim().toLowerCase()
  )
    throw new OnboardingContinuationError("IDENTITY")
  if (!data.emailVerifiedAt) throw new OnboardingContinuationError("UNVERIFIED")
  return data
}

/** An ISO 3166-1 alpha-2 code such as NG, or null. */
function normalizeCountryCode(value?: string | null) {
  const code = value?.trim().toUpperCase()
  return code && /^[A-Z]{2}$/.test(code) ? code : null
}

const OTP_TTL_MINUTES = 10
const SESSION_TTL_DAYS = 90

function requireMobileSignupAgeBand(
  mode: MobileAuthMode,
  band: AccountAgeBand | null | undefined,
) {
  if (mode !== "sign_up") return null
  if (
    band === AccountAgeBand.AGE_13_TO_15 ||
    band === AccountAgeBand.AGE_16_TO_17 ||
    band === AccountAgeBand.ADULT
  )
    return band
  throw new Error("Choose an eligible age range before creating an account.")
}

async function ensureMobileSignupAgeBand(
  db: DbClient,
  userId: string,
  band: AccountAgeBand | null,
) {
  if (!band) return
  await db.user.updateMany({
    data: { ageBand: band, ageDeclaredAt: new Date() },
    where: { id: userId, ageBand: AccountAgeBand.UNDECLARED },
  })
  const user = await db.user.findUnique({
    select: { ageBand: true },
    where: { id: userId },
  })
  if (user?.ageBand !== band)
    throw new Error("This account's age range is already set.")
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

function cleanText(value: string | null | undefined) {
  const text = value?.trim()
  return text ? text : null
}

function getEmailDisplayName(email: string) {
  return email.split("@")[0] || email
}

function hashOtp(code: string) {
  return createHash("sha256").update(code).digest("hex")
}

export { shouldUseFixedMobileOwnerOtp } from "./mobile-otp-development-policy"

function createOtpCode() {
  if (shouldUseFixedMobileOwnerOtp(process.env)) {
    return "123456"
  }

  return randomInt(0, 1_000_000).toString().padStart(6, "0")
}

async function previewQaEmailLoginDomain(email: string, mode: MobileAuthMode) {
  if (
    mode !== "login" ||
    process.env.APP_ENV !== "preview" ||
    process.env.VERCEL_ENV === "production" ||
    !email.endsWith(".test")
  )
    return null
  const domain = email.slice(email.lastIndexOf("@") + 1)
  return (await managedQaDomainEnabled(domain)) ? domain : null
}

function createSessionToken() {
  return randomBytes(32).toString("hex")
}

function addMinutes(date: Date, minutes: number) {
  const next = new Date(date)
  next.setMinutes(next.getMinutes() + minutes)
  return next
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

async function getFirstActiveTenantForUser(
  db: DbClient,
  input: { userId: string; qaDomain?: string },
  options: { includeInvited?: boolean } = {},
): Promise<MobileAuthTenantSummary | null> {
  const membershipAccess =
    options.includeInvited === false
      ? { status: "ACTIVE" as const }
      : {
          OR: [
            { status: "ACTIVE" as const },
            {
              role: {
                in: [
                  MembershipRole.CASHIER,
                  MembershipRole.MANAGER,
                  MembershipRole.OPERATOR,
                ],
              },
              status: "INVITED" as const,
            },
          ],
        }

  const membership = await db.membership.findFirst({
    where: {
      ...membershipAccess,
      userId: input.userId,
      tenant: {
        isActive: true,
        ...(input.qaDomain
          ? {
              dataClassification: "QA" as const,
              qaSourceDomain: input.qaDomain,
              qaPurgeStartedAt: null,
            }
          : {}),
      },
    },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    select: {
      role: true,
      status: true,
      staffAccessMode: true,
      catalogEditor: true,
      retailOpsStaffProfile: { select: { defaultStoreId: true } },
      staffStoreAssignments: {
        where: { status: "ACTIVE", store: { status: "ACTIVE" } },
        select: { storeId: true, role: true },
      },
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
          countryCode: true,
          currencyCode: true,
          stores: {
            where: { status: { not: "ARCHIVED" } },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              name: true,
              status: true,
              countryCode: true,
              currencyCode: true,
              metadata: true,
            },
          },
        },
      },
    },
  })

  if (!membership) return null

  const stores = membership.tenant.stores.filter(
    (store) =>
      membership.staffAccessMode !== "SCOPED" ||
      ["OWNER", "ADMIN"].includes(membership.role) ||
      membership.staffStoreAssignments.some((row) => row.storeId === store.id),
  )
  const activeStore =
    stores.find(
      (store) =>
        store.id === membership.retailOpsStaffProfile?.defaultStoreId &&
        store.status === "ACTIVE",
    ) ??
    stores.find((store) => store.status === "ACTIVE") ??
    stores[0] ??
    null

  return {
    countryCode: canonicalBusinessCountryCode(
      membership.tenant.countryCode,
      membership.tenant.stores,
    ),
    currencyCode:
      activeStore?.currencyCode ??
      normalizeOperatingCurrencyCode(membership.tenant.currencyCode),
    id: membership.tenant.id,
    name: membership.tenant.name,
    role:
      membership.staffAccessMode === "SCOPED" &&
      !["OWNER", "ADMIN"].includes(membership.role)
        ? (membership.staffStoreAssignments.find(
            (row) => row.storeId === activeStore?.id,
          )?.role ?? membership.role)
        : membership.role,
    staffAccessMode: membership.staffAccessMode,
    catalogEditor:
      membership.catalogEditor &&
      membership.staffStoreAssignments.some((row) => row.role === "MANAGER"),
    slug: membership.tenant.slug,
    status: membership.status,
    storeId: activeStore?.id ?? null,
    storeName: activeStore?.name ?? null,
    setupPending:
      membership.role === "OWNER" &&
      readBusinessOnboardingFactsFromStoreMetadata(activeStore?.metadata)
        ?.setupStatus === "pending",
  }
}

export async function getMobileAccessProfile(
  db: DbClient,
  input: { userId: string },
): Promise<MobileAccessProfile> {
  const [tenant, linkedConversation, followedShop] = await Promise.all([
    getFirstActiveTenantForUser(db, input, { includeInvited: false }),
    db.storeConversationAccountAccess.findFirst({
      where: {
        accountUserId: input.userId,
        status: "ACTIVE",
      },
      select: { id: true },
    }),
    // Older test doubles have no shop follows: treat as none.
    db.shopFollow?.findFirst({
      where: { userId: input.userId },
      select: { id: true },
    }) ?? null,
  ])

  return {
    hasBusinessAccess: Boolean(
      tenant &&
        (tenant.staffAccessMode !== "SCOPED" ||
          ["OWNER", "ADMIN"].includes(tenant.role) ||
          tenant.storeId),
    ),
    hasCustomerHistory: Boolean(linkedConversation),
    ...(followedShop ? { hasShops: true } : {}),
    ...(tenant?.setupPending ? { setupPending: true } : {}),
  }
}

async function ensureOwnerTenant(
  db: DbClient,
  input: {
    addressLine1?: string | null
    businessProfileKey?: string | null
    businessProfileVersion?: 1 | null
    requestedSlug?: string
    businessName: string
    city?: string | null
    countryCode?: string | null
    region?: string | null
    currencyCode: OperatingCurrencyCode
    operatingModel?: BusinessOperatingModel | null
    orderChannels?: string[] | null
    otherBusinessDescription?: string | null
    userId: string
    phone?: string | null
    teamSize?: string | null
  },
): Promise<MobileAuthTenantSummary> {
  const existing = await getFirstActiveTenantForUser(db, {
    userId: input.userId,
  })

  if (existing) return existing

  return createOwnerSignupBusiness(db, input)
}

async function createMobileSession(
  db: DbClient,
  input: { tenant: MobileAuthTenantSummary | null; userId: string },
): Promise<Pick<MobileAuthSessionResult, "expiresAt" | "token">> {
  if (await isAccountPrivacyAccessBlocked(db, input.userId))
    throw new Error("This account is being closed.")
  if (await isLegalSignupSessionBlocked(db, input.userId))
    throw new Error("Account setup is incomplete. Contact support.")
  const now = new Date()
  const expiresAt = addDays(now, SESSION_TTL_DAYS)
  const session = await db.session.create({
    data: {
      expiresAt,
      token: createSessionToken(),
      userId: input.userId,
    },
    select: {
      expiresAt: true,
      token: true,
    },
  })

  return session
}

/** Issues the ordinary mobile session after an independent credential check. */
export async function createMobileSessionForVerifiedUser(
  db: DbClient,
  userId: string,
  proof: "email" | "phone" = "email",
  qaDomain?: string,
): Promise<MobileAuthSessionResult> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      phoneVerifiedAt: true,
      name: true,
    },
  })
  if (
    !user ||
    (proof === "phone" ? !user.phoneVerifiedAt : !user.emailVerified)
  )
    throw new Error("A verified account is required.")
  const age = await getCustomerAccountAgeStatus(db, user.id)
  const tenant = age.eligible
    ? await getFirstActiveTenantForUser(db, { userId: user.id, qaDomain })
    : null
  if (qaDomain && !tenant)
    throw new Error("No matching QA workspace is available for this account.")
  const accessProfile = age.eligible
    ? await getMobileAccessProfile(db, { userId: user.id })
    : { hasBusinessAccess: false, hasCustomerHistory: false }
  const session = await createMobileSession(db, { tenant, userId: user.id })
  return {
    accessProfile,
    expiresAt: session.expiresAt,
    profile: {
      businessId: tenant?.id ?? null,
      businessName: tenant?.name ?? null,
      countryCode: tenant?.countryCode ?? null,
      currencyCode: tenant?.currencyCode ?? "NGN",
      email: user.email.endsWith("@phone.ewatrade.invalid") ? "" : user.email,
      id: user.id,
      name: user.name,
      role: tenant?.role ?? "NONE",
      staffAccessMode: tenant?.staffAccessMode,
      catalogEditor: tenant?.catalogEditor,
      status: tenant?.status ?? "NONE",
    },
    tenant,
    token: session.token,
  }
}

/** Durable per-address throttle for the server-side Better Auth password call. */
export async function consumeMobilePasswordAttempt(
  db: DbClient,
  email: string,
  now = new Date(),
): Promise<boolean> {
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  const bucketDigest = createHmac("sha256", secret)
    .update(`mobile-password:${email.trim().toLowerCase()}`)
    .digest("hex")
  const windowMs = 15 * 60_000
  const maximum = 8
  return db.$transaction(
    async (tx) => {
      const bucket = await tx.accountPrivacyRateBucket.findUnique({
        where: { bucketDigest },
      })
      const inWindow = Boolean(
        bucket && now.getTime() - bucket.windowStartedAt.getTime() < windowMs,
      )
      if (inWindow && bucket && bucket.sentCount >= maximum) return false
      await tx.accountPrivacyRateBucket.upsert({
        where: { bucketDigest },
        create: { bucketDigest, sentCount: 1, windowStartedAt: now },
        update: {
          sentCount: inWindow ? { increment: 1 } : 1,
          windowStartedAt: inWindow ? undefined : now,
        },
      })
      return true
    },
    { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
  )
}

export class MobileOtpAttemptError extends Error {}
export class MobileOtpRateLimitError extends Error {}

/** Atomic fixed-window counters persist independently of rejected challenge requests. */
async function consumeOwnerOtpBudget(
  db: DbClient,
  key: string,
  maximum: number,
  windowMs: number,
  now: Date,
) {
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET
  if (!secret) throw new Error("Authentication secret is required")
  const bucketDigest = createHmac("sha256", secret)
    .update(`owner-email-otp:${key}:${Math.floor(now.getTime() / windowMs)}`)
    .digest("hex")
  const row = await db.accountPrivacyRateBucket.upsert({
    where: { bucketDigest },
    create: { bucketDigest, sentCount: 1, windowStartedAt: now },
    update: { sentCount: { increment: 1 } },
    select: { sentCount: true },
  })
  if (row.sentCount > maximum)
    throw new MobileOtpRateLimitError(
      "Too many codes requested. Try again later.",
    )
}

export async function createMobileOwnerOtp(
  db: DbClient,
  input: {
    accessToken?: string
    ageBand?: AccountAgeBand
    acceptedTerms?: true
    acknowledgedPrivacyNotice?: true
    addressLine1?: string | null
    businessProfileKey?: string | null
    businessProfileVersion?: 1 | null
    requestedSlug?: string
    businessName?: string | null
    city?: string | null
    countryCode?: string | null
    region?: string | null
    currencyCode?: OperatingCurrencyCode | null
    email: string
    legalVersion?: string
    mode: MobileAuthMode
    name?: string | null
    operatingModel?: BusinessOperatingModel | null
    orderChannels?: string[] | null
    otherBusinessDescription?: string | null
    phone?: string | null
    showPreviewQaCode?: boolean
    teamSize?: string | null
  },
  networkSource = "unknown",
  credentialContext?: MobileOwnerCredentialContext,
): Promise<MobileOwnerOtpResult> {
  const ageBand = requireMobileSignupAgeBand(input.mode, input.ageBand)
  const legalPublication =
    input.mode === "sign_up"
      ? resolveLegalSignupChoice(input, currentEffectiveLegalPublication())
      : null
  await requireMobileApprovedSignup(db, input)
  const email = normalizeEmail(input.email)
  const previewQaDomain =
    input.showPreviewQaCode && !credentialContext
      ? await previewQaEmailLoginDomain(email, input.mode)
      : null
  const code = credentialContext
    ? randomInt(0, 1_000_000).toString().padStart(6, "0")
    : previewQaDomain
      ? "123456"
      : createOtpCode()
  const now = new Date()
  const expiresAt = addMinutes(now, OTP_TTL_MINUTES)
  const identifier = buildOwnerCredentialIdentifier(
    { email, mode: input.mode },
    credentialContext,
  )
  await consumeOwnerOtpBudget(
    db,
    `network:${networkSource}`,
    20,
    15 * 60_000,
    now,
  )
  await consumeOwnerOtpBudget(db, `email:${email}`, 5, 15 * 60_000, now)
  const previous = await db.verification.findFirst({
    where: { identifier },
    orderBy: { createdAt: "desc" },
  })
  if (previous && now.getTime() - previous.createdAt.getTime() < 60_000)
    throw new MobileOtpRateLimitError(
      "Wait one minute before requesting another code.",
    )
  await consumeOwnerOtpBudget(db, `cooldown:${email}`, 1, 60_000, now)
  if (input.mode === "sign_up") {
    const existing = await db.user.findUnique({
      where: { email },
      select: { emailVerified: true },
    })
    if (existing?.emailVerified)
      return { code, email, expiresAt, deliverySuppressed: true }
  }

  await db.verification.deleteMany({
    where: { identifier },
  })

  await db.verification.create({
    data: {
      expiresAt,
      identifier,
      value: JSON.stringify({
        accessToken: input.accessToken,
        ageBand,
        addressLine1: cleanText(input.addressLine1),
        businessProfileKey: cleanText(input.businessProfileKey),
        businessProfileVersion: input.businessProfileVersion === 1 ? 1 : null,
        requestedSlug: input.requestedSlug,
        businessName: cleanText(input.businessName),
        city: cleanText(input.city),
        codeHash: hashOwnerCredential(
          code,
          { email, mode: input.mode },
          credentialContext,
        ),
        attempts: 0,
        countryCode: normalizeCountryCode(input.countryCode),
        region: cleanText(input.region),
        legalVersion: legalPublication?.version ?? null,
        legalDocumentHash: legalPublication?.documentHash ?? null,
        currencyCode:
          input.mode === "sign_up"
            ? normalizeOperatingCurrencyCode(input.currencyCode)
            : null,
        mode: input.mode,
        name: cleanText(input.name),
        previewQaDomain: previewQaDomain ?? undefined,
        operatingModel: cleanText(input.operatingModel),
        orderChannels: input.orderChannels ?? [],
        otherBusinessDescription: cleanText(input.otherBusinessDescription),
        phone: cleanText(input.phone),
        teamSize: cleanText(input.teamSize),
      }),
    },
  })

  return {
    code,
    email,
    expiresAt,
    ...(previewQaDomain ? { previewQaCode: code } : {}),
  }
}

export async function verifyMobileOwnerOtp(
  db: DbClient,
  input: {
    accessToken?: string
    ageBand?: AccountAgeBand
    addressLine1?: string | null
    businessProfileKey?: string | null
    businessProfileVersion?: 1 | null
    requestedSlug?: string
    businessName?: string | null
    city?: string | null
    code: string
    countryCode?: string | null
    region?: string | null
    currencyCode?: OperatingCurrencyCode | null
    email: string
    mode: MobileAuthMode
    name?: string | null
    operatingModel?: BusinessOperatingModel | null
    orderChannels?: string[] | null
    otherBusinessDescription?: string | null
    phone?: string | null
    teamSize?: string | null
  },
  credentialContext?: MobileOwnerCredentialContext,
): Promise<MobileAuthSessionResult> {
  const email = normalizeEmail(input.email)
  const identifier = buildOwnerCredentialIdentifier(
    { email, mode: input.mode },
    credentialContext,
  )
  const verification = await db.verification.findFirst({
    where: {
      expiresAt: { gt: new Date() },
      identifier,
    },
    orderBy: { createdAt: "desc" },
  })

  if (!verification) {
    throw new Error("The verification code has expired. Request a new code.")
  }

  let payload: {
    accessToken?: string
    ageBand?: AccountAgeBand | null
    addressLine1?: string | null
    businessProfileKey?: string | null
    businessProfileVersion?: 1 | null
    requestedSlug?: string
    businessName?: string | null
    legalVersion?: string | null
    legalDocumentHash?: string | null
    city?: string | null
    attempts?: number
    codeHash?: string
    countryCode?: string | null
    region?: string | null
    currencyCode?: OperatingCurrencyCode | null
    name?: string | null
    operatingModel?: BusinessOperatingModel | null
    orderChannels?: string[] | null
    otherBusinessDescription?: string | null
    phone?: string | null
    previewQaDomain?: string
    teamSize?: string | null
  }

  try {
    payload = JSON.parse(verification.value)
  } catch {
    throw new Error("The verification code could not be read.")
  }

  const attempts = payload.attempts ?? 0
  if (
    !Number.isInteger(attempts) ||
    attempts < 0 ||
    attempts >= 5 ||
    !payload.codeHash ||
    !/^[a-f0-9]{64}$/.test(payload.codeHash)
  )
    throw new MobileOtpAttemptError(
      "Too many incorrect codes. Request a new code.",
    )
  if (
    !/^\d{6}$/.test(input.code) ||
    !timingSafeEqual(
      Buffer.from(payload.codeHash, "hex"),
      Buffer.from(
        hashOwnerCredential(
          input.code,
          { email, mode: input.mode },
          credentialContext,
        ),
        "hex",
      ),
    )
  ) {
    const nextAttempts = attempts + 1
    await db.verification.update({
      where: { id: verification.id },
      data: {
        value: JSON.stringify({ ...payload, attempts: nextAttempts }),
        ...(nextAttempts >= 5 ? { expiresAt: new Date() } : {}),
      },
    })
    throw new MobileOtpAttemptError("The verification code is incorrect.")
  }

  if (input.accessToken !== payload.accessToken)
    throw new OnboardingContinuationError("CONFLICT")

  if (payload.previewQaDomain !== undefined) {
    const qaDomain = payload.previewQaDomain
    if (
      credentialContext ||
      !qaDomain ||
      (await previewQaEmailLoginDomain(email, input.mode)) !== qaDomain
    )
      throw new Error("The verification code has expired. Request a new code.")
    // The displayed code is public. An ordinary session must be limited to an
    // account whose existing access is entirely within this QA namespace.
    const qaTenant = {
      dataClassification: "QA" as const,
      qaSourceDomain: qaDomain,
      qaPurgeStartedAt: null,
    }
    const qaUser = await db.user.findFirst({
      where: {
        email,
        emailVerified: true,
        isPlatformAdmin: false,
        memberships: {
          some: {
            status: "ACTIVE",
            tenant: { ...qaTenant, isActive: true },
          },
          every: { tenant: qaTenant },
        },
        storeConversationAccountAccesses: { none: { status: "ACTIVE" } },
      },
      select: { id: true },
    })
    if (!qaUser) throw new Error("A verified Preview QA account is required.")
    await db.verification.deleteMany({ where: { identifier } })
    return createMobileSessionForVerifiedUser(db, qaUser.id, "email", qaDomain)
  }

  const approvedOnboarding = await requireMobileApprovedSignup(db, {
    ...input,
    businessName: payload.businessName,
  })
  const signupAgeBand = requireMobileSignupAgeBand(input.mode, payload.ageBand)
  if (signupAgeBand && input.ageBand !== signupAgeBand)
    throw new Error("The age choice changed. Restart account creation.")

  const legalPublication =
    input.mode === "sign_up"
      ? resolveLegalSignupChoice(
          payload.legalVersion
            ? {
                legalVersion: payload.legalVersion,
                acceptedTerms: true,
                acknowledgedPrivacyNotice: true,
              }
            : {},
          currentEffectiveLegalPublication(),
        )
      : null
  if (
    (legalPublication?.documentHash ?? null) !==
    (payload.legalDocumentHash ?? null)
  )
    throw new Error(
      "The legal documents changed. Restart signup and review them.",
    )

  await db.verification.deleteMany({
    where: { identifier },
  })

  const displayName =
    cleanText(input.name) ??
    cleanText(payload.name) ??
    getEmailDisplayName(email)
  const businessName =
    cleanText(input.businessName) ??
    cleanText(payload.businessName) ??
    "My Business"
  const addressLine1 =
    cleanText(input.addressLine1) ?? cleanText(payload.addressLine1)
  const businessProfileKey =
    cleanText(input.businessProfileKey) ?? cleanText(payload.businessProfileKey)
  const businessProfileVersion =
    input.businessProfileVersion === 1 || payload.businessProfileVersion === 1
      ? 1
      : null
  const city = cleanText(input.city) ?? cleanText(payload.city)
  const operatingModel = input.operatingModel ?? payload.operatingModel ?? null
  const orderChannels = input.orderChannels ?? payload.orderChannels ?? []
  const otherBusinessDescription =
    cleanText(input.otherBusinessDescription) ??
    cleanText(payload.otherBusinessDescription)
  const phone = cleanText(input.phone) ?? cleanText(payload.phone)
  const teamSize = cleanText(input.teamSize) ?? cleanText(payload.teamSize)
  const currencyCode = normalizeOperatingCurrencyCode(
    input.currencyCode ?? payload.currencyCode,
  )
  const countryCode =
    normalizeCountryCode(input.countryCode) ??
    normalizeCountryCode(payload.countryCode)
  const region = cleanText(input.region) ?? cleanText(payload.region)

  const existingUser = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      emailVerified: true,
      name: true,
      ageBand: true,
    },
  })

  if (input.mode === "sign_up" && existingUser?.emailVerified)
    throw new Error("Use your existing sign-in method for this account.")

  if (
    signupAgeBand &&
    existingUser?.ageBand !== AccountAgeBand.UNDECLARED &&
    existingUser?.ageBand !== undefined &&
    existingUser.ageBand !== signupAgeBand
  )
    throw new Error("This account's age range is already set.")

  if (input.mode === "login" && !existingUser) {
    throw new MobileAccountNotFoundError()
  }

  const user =
    input.mode === "login" && existingUser
      ? await db.user.update({
          where: { id: existingUser.id },
          data: {
            emailVerified: true,
            emailVerifiedAt: new Date(),
          },
          select: { email: true, id: true, name: true },
        })
      : await db.user.upsert({
          create: {
            ageBand: signupAgeBand ?? undefined,
            ageDeclaredAt: signupAgeBand ? new Date() : undefined,
            displayName,
            email,
            emailVerified: true,
            emailVerifiedAt: new Date(),
            name: displayName,
          },
          update: {
            ageBand:
              existingUser?.ageBand === AccountAgeBand.UNDECLARED
                ? (signupAgeBand ?? undefined)
                : undefined,
            ageDeclaredAt:
              signupAgeBand &&
              existingUser?.ageBand === AccountAgeBand.UNDECLARED
                ? new Date()
                : undefined,
            displayName,
            emailVerified: true,
            emailVerifiedAt: new Date(),
            name: displayName,
          },
          where: { email },
          select: {
            email: true,
            id: true,
            name: true,
          },
        })

  await ensureMobileSignupAgeBand(db, user.id, signupAgeBand)

  const age = await getCustomerAccountAgeStatus(db, user.id)

  const tenant = !age.eligible
    ? null
    : input.mode === "sign_up"
      ? await ensureOwnerTenant(db, {
          addressLine1,
          businessProfileKey,
          businessProfileVersion,
          businessName,
          requestedSlug: payload.requestedSlug,
          city,
          countryCode: countryCode ?? approvedOnboarding?.draft?.countryCode,
          region: region ?? approvedOnboarding?.draft?.region,
          currencyCode,
          operatingModel,
          orderChannels,
          otherBusinessDescription,
          userId: user.id,
          phone,
          teamSize,
        })
      : await getFirstActiveTenantForUser(db, { userId: user.id })

  if (legalPublication) {
    const acceptance = await recordLegalAcceptance(db, {
      userId: user.id,
      version: legalPublication.version,
      surface: credentialContext ? "whatsapp" : "mobile",
    })
    if (acceptance.documentHash !== legalPublication.documentHash)
      throw new Error("The legal documents changed. Restart signup.")
  }

  const accessProfile = age.eligible
    ? await getMobileAccessProfile(db, { userId: user.id })
    : { hasBusinessAccess: false, hasCustomerHistory: false }

  if (input.mode === "sign_up" && input.accessToken) {
    if (!tenant)
      throw new Error("Your account is not eligible for workspace setup.")
    await consumeApprovedOnboarding(db, {
      token: input.accessToken,
      email,
      businessName: tenant.name,
    })
  }

  const session = await createMobileSession(db, {
    tenant,
    userId: user.id,
  })

  return {
    accessProfile,
    expiresAt: session.expiresAt,
    profile: {
      businessId: tenant?.id ?? null,
      businessName: tenant?.name ?? null,
      countryCode: tenant?.countryCode ?? null,
      currencyCode: tenant?.currencyCode ?? "NGN",
      email: user.email,
      id: user.id,
      name: user.name || displayName,
      role: tenant?.role ?? "NONE",
      staffAccessMode: tenant?.staffAccessMode,
      catalogEditor: tenant?.catalogEditor,
      status: tenant?.status ?? "NONE",
    },
    tenant,
    token: session.token,
  }
}

export async function verifyMobileGoogleIdentity(
  db: DbClient,
  input: MobileGoogleIdentityInput,
) {
  return verifyMobileSocialIdentity(db, { ...input, provider: "google" })
}

export async function verifyMobileSocialIdentity(
  db: DbClient,
  input: MobileGoogleIdentityInput & { provider: "google" | "apple" },
): Promise<MobileAuthSessionResult> {
  const signupAgeBand = requireMobileSignupAgeBand(input.mode, input.ageBand)
  const legalPublication =
    input.mode === "sign_up"
      ? resolveLegalSignupChoice(input, currentEffectiveLegalPublication())
      : null
  const approvedOnboarding = await requireMobileApprovedSignup(db, input)
  const email = normalizeEmail(input.email)
  const providerId = input.provider
  const providerAccountId = input.providerAccountId.trim()

  if (!providerAccountId) {
    throw new Error("The sign-in provider did not return an account id.")
  }

  const linkedAccount = await db.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: providerId,
        providerAccountId,
      },
    },
    select: {
      userId: true,
    },
  })
  const existingUser = await db.user.findUnique({
    where: linkedAccount ? { id: linkedAccount.userId } : { email },
    select: {
      ageBand: true,
      id: true,
      name: true,
      email: true,
    },
  })

  const displayName =
    (linkedAccount
      ? (cleanText(existingUser?.name) ?? cleanText(input.name))
      : (cleanText(input.name) ?? cleanText(existingUser?.name))) ??
    getEmailDisplayName(existingUser?.email ?? email)
  const businessName = cleanText(input.businessName) ?? "My Business"
  const now = new Date()
  const userId = linkedAccount?.userId ?? existingUser?.id
  if (
    signupAgeBand &&
    existingUser?.ageBand !== AccountAgeBand.UNDECLARED &&
    existingUser?.ageBand !== undefined &&
    existingUser.ageBand !== signupAgeBand
  )
    throw new Error("This account's age range is already set.")
  if (input.mode === "login" && !userId) throw new MobileAccountNotFoundError()
  if (userId && (await isAccountPrivacyAccessBlocked(db, userId)))
    throw new Error("This account is being closed.")

  const user = userId
    ? await db.user.update({
        data: {
          ageBand:
            signupAgeBand && existingUser?.ageBand === AccountAgeBand.UNDECLARED
              ? signupAgeBand
              : undefined,
          ageDeclaredAt:
            signupAgeBand && existingUser?.ageBand === AccountAgeBand.UNDECLARED
              ? now
              : undefined,
          avatarUrl: cleanText(input.image) ?? undefined,
          displayName,
          emailVerified: linkedAccount ? undefined : true,
          emailVerifiedAt: linkedAccount ? undefined : now,
          image: cleanText(input.image) ?? undefined,
          name: displayName,
        },
        where: { id: userId },
        select: {
          email: true,
          id: true,
          name: true,
        },
      })
    : await db.user.create({
        data: {
          ageBand: signupAgeBand ?? undefined,
          ageDeclaredAt: signupAgeBand ? now : undefined,
          avatarUrl: cleanText(input.image),
          displayName,
          email,
          emailVerified: true,
          emailVerifiedAt: now,
          image: cleanText(input.image),
          name: displayName,
        },
        select: {
          email: true,
          id: true,
          name: true,
        },
      })

  await ensureMobileSignupAgeBand(db, user.id, signupAgeBand)

  const age = await getCustomerAccountAgeStatus(db, user.id)

  await db.account.upsert({
    create: {
      accountId: providerAccountId,
      idToken: cleanText(input.idToken),
      provider: providerId,
      providerAccountId,
      providerId,
      userId: user.id,
    },
    update: {
      idToken: cleanText(input.idToken) ?? undefined,
      userId: user.id,
    },
    where: {
      provider_providerAccountId: {
        provider: providerId,
        providerAccountId,
      },
    },
  })

  const tenant = !age.eligible
    ? null
    : input.mode === "sign_up"
      ? await ensureOwnerTenant(db, {
          addressLine1: input.addressLine1,
          businessProfileKey: input.businessProfileKey,
          businessProfileVersion: input.businessProfileVersion,
          businessName,
          requestedSlug: input.requestedSlug,
          city: input.city,
          countryCode:
            normalizeCountryCode(input.countryCode) ??
            approvedOnboarding?.draft?.countryCode,
          region: cleanText(input.region) ?? approvedOnboarding?.draft?.region,
          currencyCode: normalizeOperatingCurrencyCode(input.currencyCode),
          operatingModel: input.operatingModel,
          orderChannels: input.orderChannels,
          otherBusinessDescription: input.otherBusinessDescription,
          userId: user.id,
          phone: input.phone,
          teamSize: input.teamSize,
        })
      : await getFirstActiveTenantForUser(db, { userId: user.id })

  if (legalPublication) {
    const acceptance = await recordLegalAcceptance(db, {
      userId: user.id,
      version: legalPublication.version,
      surface: "mobile",
    })
    if (acceptance.documentHash !== legalPublication.documentHash)
      throw new Error("The legal documents changed. Restart signup.")
  }

  const accessProfile = age.eligible
    ? await getMobileAccessProfile(db, { userId: user.id })
    : { hasBusinessAccess: false, hasCustomerHistory: false }

  if (input.mode === "sign_up" && input.accessToken) {
    if (!tenant)
      throw new Error("Your account is not eligible for workspace setup.")
    await consumeApprovedOnboarding(db, {
      token: input.accessToken,
      email,
      businessName: tenant.name,
    })
  }

  const session = await createMobileSession(db, {
    tenant,
    userId: user.id,
  })

  return {
    accessProfile,
    expiresAt: session.expiresAt,
    profile: {
      businessId: tenant?.id ?? null,
      businessName: tenant?.name ?? null,
      countryCode: tenant?.countryCode ?? null,
      currencyCode: tenant?.currencyCode ?? "NGN",
      email: user.email,
      id: user.id,
      name: user.name || displayName,
      role: tenant?.role ?? "NONE",
      staffAccessMode: tenant?.staffAccessMode,
      catalogEditor: tenant?.catalogEditor,
      status: tenant?.status ?? "NONE",
    },
    tenant,
    token: session.token,
  }
}
