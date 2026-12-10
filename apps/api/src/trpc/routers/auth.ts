import { auth } from "@ewatrade/auth"
import {
  createWhatsAppOtpSender,
  readWhatsAppOtpConfig,
} from "@ewatrade/communications"
import {
  OnboardingContinuationError,
  onboardingDraftSchema,
  readApprovedOnboarding,
  saveApprovedOnboardingDraft,
  verifyApprovedOnboardingEmail,
} from "@ewatrade/db/onboarding-continuation"
import {
  StoreLinkConflictError,
  StoreLinkRateLimitError,
  checkStoreLinkAvailability,
} from "@ewatrade/db/queries"
import {
  consumeMobileAppleChallenge,
  createMobileAppleChallenge,
  getMobileAppleChallenge,
  verifyMobileAppleIdentity,
} from "@ewatrade/db/queries"
import {
  MobileAccountNotFoundError,
  MobileOtpAttemptError,
  MobileOtpRateLimitError,
  consumeMobilePasswordAttempt,
  createMobileOwnerOtp,
  createMobileSessionForVerifiedUser,
  createPhoneOtp,
  getCustomerAccountAgeStatus,
  getMobileAccessProfile,
  hasMobileAuthMembership,
  isLocalPhoneAuth,
  isMobilePasswordEmailVerified,
  shouldUseFixedMobileOwnerOtp,
  verifyMobileGoogleIdentity,
  verifyMobileOwnerOtp,
  verifyPhoneOtp,
} from "@ewatrade/db/queries"
import {
  type EmailRoutingEnv,
  createEmailMessage,
  createTestRoutedEmailMessages,
  dispatchEmailMessages,
  renderMobileOwnerOtpTemplate,
} from "@ewatrade/email"
import { AppError, ruleRejectedError } from "@ewatrade/errors"
import {
  BUSINESS_OPERATING_MODEL_KEYS,
  BUSINESS_ORDER_CHANNEL_KEYS,
  BUSINESS_PROFILE_SCHEMA_VERSION,
  BUSINESS_TEAM_SIZE_KEYS,
  OPERATING_CURRENCY_CODES,
  isBusinessProfileKey,
} from "@ewatrade/utils"
import {
  currentEffectiveLegalPublication,
  isLegalTestingEnvironment,
  isSignupAvailableForLegalPublication,
  resolveLegalSignupChoice,
} from "@ewatrade/utils/legal-approval"
import {
  ManagedQaIdentityUnavailableError,
  getQaPolicyEnvironment,
} from "@ewatrade/utils/qa-policy-server"
import { isValidStoreLink } from "@ewatrade/utils/store-link"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import {
  accountPhoneStatus,
  requestAccountPhoneOtp,
  verifyAccountPhoneOtp,
} from "../../auth/account-phone"
import {
  appleCredentialExchangeConfigured,
  exchangeAppleAuthorizationCode,
} from "../../auth/apple-credentials"
import { verifyAppleIdToken } from "../../auth/mobile-apple"
import { verifyGoogleIdToken } from "../../auth/mobile-google"
import { qaScopedMembershipWhere } from "../../utils/qa-session-access"
import {
  authenticatedProcedure,
  createTRPCRouter,
  mobileEntryProcedure,
  publicProcedure,
} from "../init"

const emailSchema = z.string().trim().toLowerCase().pipe(z.email())
const onboardingTokenSchema = z.string().regex(/^ea_[A-Za-z0-9_-]{43}$/)

function onboardingFailure(error: unknown): never {
  if (error instanceof OnboardingContinuationError)
    throw new TRPCError({
      code: error.code === "CONFLICT" ? "CONFLICT" : "PRECONDITION_FAILED",
      cause: new AppError({ code: `ONBOARDING_${error.code}`, cause: error }),
      message: error.message,
    })
  throw new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: "Setup is temporarily unavailable. Try again.",
  })
}
export const mobilePasswordSignInSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(1024),
  })
  .strict()

const mobileAuthModeSchema = z.enum(["login", "sign_up"])
const businessProfileKeySchema = z
  .string()
  .trim()
  .refine(isBusinessProfileKey, "Select a supported business category")
const optionalBusinessDescriptionSchema = z
  .string()
  .trim()
  .max(240)
  .optional()
  .refine(
    (value) => !value || value.length >= 2,
    "Describe the business in at least 2 characters",
  )

type MobileSignupProfileInput = {
  ageBand?: "AGE_13_TO_15" | "AGE_16_TO_17" | "ADULT"
  businessProfileKey?: string
  businessProfileVersion?: 1
  mode: "login" | "sign_up"
  requestedSlug?: string
  businessName?: string
  operatingModel?: string
  orderChannels?: string[]
  otherBusinessDescription?: string
  teamSize?: string
}

function requireMobileSignupProfile(
  value: MobileSignupProfileInput,
  ctx: z.RefinementCtx,
) {
  if (value.mode !== "sign_up") return

  if (value.requestedSlug && !value.businessName?.trim())
    ctx.addIssue({
      code: "custom",
      path: ["businessName"],
      message: "Enter your business name",
    })
  if (
    value.businessProfileKey === "other-mixed-business" &&
    !value.otherBusinessDescription?.trim()
  )
    ctx.addIssue({
      code: "custom",
      path: ["otherBusinessDescription"],
      message: "Tell us what your business does",
    })
  if (!value.ageBand)
    ctx.addIssue({
      code: "custom",
      message: "Choose an eligible age range",
      path: ["ageBand"],
    })
}

const mobileOwnerAuthShape = {
  accessToken: onboardingTokenSchema.optional(),
  ageBand: z.enum(["AGE_13_TO_15", "AGE_16_TO_17", "ADULT"]).optional(),
  addressLine1: z.string().trim().min(3).max(200).optional(),
  businessProfileKey: businessProfileKeySchema.optional(),
  businessProfileVersion: z.literal(BUSINESS_PROFILE_SCHEMA_VERSION).optional(),
  requestedSlug: z
    .string()
    .refine(isValidStoreLink, "Choose a valid store link")
    .optional(),
  businessName: z.string().trim().min(1).max(120).optional(),
  city: z.string().trim().min(2).max(120).optional(),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
  currencyCode: z.enum(OPERATING_CURRENCY_CODES).optional(),
  region: z.string().trim().max(120).optional(),
  contactEmail: emailSchema.optional(),
  email: emailSchema,
  mode: mobileAuthModeSchema,
  name: z.string().trim().min(1).max(120).optional(),
  operatingModel: z.enum(BUSINESS_OPERATING_MODEL_KEYS).optional(),
  orderChannels: z.array(z.enum(BUSINESS_ORDER_CHANNEL_KEYS)).max(5).optional(),
  otherBusinessDescription: optionalBusinessDescriptionSchema,
  phone: z.string().trim().min(7).max(40).optional(),
  teamSize: z.enum(BUSINESS_TEAM_SIZE_KEYS).optional(),
} as const

const mobileSignupLegalShape = {
  legalVersion: z.string().trim().min(1).max(64).optional(),
  acceptedTerms: z.literal(true).optional(),
  acknowledgedPrivacyNotice: z.literal(true).optional(),
} as const

function requireMobileLegalChoice(input: {
  mode: "login" | "sign_up"
  legalVersion?: string
  acceptedTerms?: true
  acknowledgedPrivacyNotice?: true
}) {
  if (input.mode === "login") {
    if (
      input.legalVersion !== undefined ||
      input.acceptedTerms !== undefined ||
      input.acknowledgedPrivacyNotice !== undefined
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Legal acceptance is available during signup only.",
      })
    return
  }
  try {
    resolveLegalSignupChoice(input)
  } catch (error) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        error instanceof Error
          ? error.message
          : "Review the current Terms and Privacy Notice.",
    })
  }
}

export const requestMobileOwnerOtpSchema = z
  .object({ ...mobileOwnerAuthShape, ...mobileSignupLegalShape })
  .strict()
  .superRefine(requireMobileSignupProfile)

export const verifyMobileOwnerOtpSchema = z
  .object({
    ...mobileOwnerAuthShape,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .strict()
  .superRefine(requireMobileSignupProfile)

export const requestPhoneOtpSchema = z
  .object({ ...mobileOwnerAuthShape, ...mobileSignupLegalShape })
  .omit({ email: true, accessToken: true })
  .extend({
    qaEntryId: z.string().uuid().optional(),
    qaToken: z.string().min(32).max(160).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/),
  })
  .strict()
  .superRefine(requireMobileSignupProfile)

export const verifyPhoneOtpSchema = z
  .object({
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/),
    mode: mobileAuthModeSchema,
    code: z.string().regex(/^\d{6}$/),
  })
  .strict()

export const verifyMobileGoogleSchema = z
  .object({
    accessToken: onboardingTokenSchema.optional(),
    ageBand: z.enum(["AGE_13_TO_15", "AGE_16_TO_17", "ADULT"]).optional(),
    ...mobileSignupLegalShape,
    addressLine1: z.string().trim().min(3).max(200).optional(),
    businessProfileKey: businessProfileKeySchema.optional(),
    businessProfileVersion: z
      .literal(BUSINESS_PROFILE_SCHEMA_VERSION)
      .optional(),
    requestedSlug: z
      .string()
      .refine(isValidStoreLink, "Choose a valid store link")
      .optional(),
    businessName: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().min(2).max(120).optional(),
    countryCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/)
      .optional(),
    currencyCode: z.enum(OPERATING_CURRENCY_CODES).optional(),
    region: z.string().trim().max(120).optional(),
    idToken: z.string().trim().min(20),
    mode: mobileAuthModeSchema,
    name: z.string().trim().min(1).max(120).optional(),
    operatingModel: z.enum(BUSINESS_OPERATING_MODEL_KEYS).optional(),
    orderChannels: z
      .array(z.enum(BUSINESS_ORDER_CHANNEL_KEYS))
      .max(5)
      .optional(),
    otherBusinessDescription: optionalBusinessDescriptionSchema,
    phone: z.string().trim().min(7).max(40).optional(),
    teamSize: z.enum(BUSINESS_TEAM_SIZE_KEYS).optional(),
  })
  .strict()
  .superRefine(requireMobileSignupProfile)

function getEmailFromAddress() {
  return process.env.EMAIL_FROM ?? "Ewatrade <noreply@ewatrade.com>"
}

function renderOtpEmail(input: {
  code: string
  expiresAt: Date
  mode: "login" | "sign_up"
}) {
  const expiresAt = input.expiresAt.toLocaleTimeString("en", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  })

  return {
    ...renderMobileOwnerOtpTemplate({
      code: input.code,
      expiresAtLabel: expiresAt,
      mode: input.mode,
    }),
    subject: "Your EwaTrade verification code",
  }
}

export function createMobileOwnerOtpEmailMessages(input: {
  code: string
  email: string
  env?: EmailRoutingEnv
  expiresAt: Date
  mode: "login" | "sign_up"
}) {
  const email = renderOtpEmail({
    code: input.code,
    expiresAt: input.expiresAt,
    mode: input.mode,
  })

  return createTestRoutedEmailMessages(
    createEmailMessage({
      from: getEmailFromAddress(),
      html: email.html,
      subject: email.subject,
      text: email.text,
      to: input.email,
    }),
    { env: input.env },
  )
}

export function shouldDispatchMobileOwnerOtpEmail(
  env: Pick<EmailRoutingEnv, "NODE_ENV"> & { APP_ENV?: string } = process.env,
) {
  return !shouldUseFixedMobileOwnerOtp(env)
}

export const authRouter = createTRPCRouter({
  storeLinkAvailability: publicProcedure
    .input(
      z
        .object({
          slug: z.string().max(120),
          emailDomain: z
            .string()
            .trim()
            .toLowerCase()
            .max(253)
            .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)
            .optional(),
        })
        .strict(),
    )
    .query(async ({ ctx, input }) => {
      try {
        return await checkStoreLinkAvailability(
          ctx.db,
          input.slug,
          ctx.privacyClientIp,
          input.emailDomain,
        )
      } catch (error) {
        if (error instanceof ManagedQaIdentityUnavailableError) {
          const refusal = new Error(
            "This email domain cannot be used for signup. Use another email address.",
          )
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: refusal.message,
            cause: ruleRejectedError(refusal, "auth.storeLinkAvailability"),
          })
        }
        if (error instanceof StoreLinkRateLimitError)
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: error.message,
          })
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            "Store-link checks are temporarily unavailable. Try again shortly.",
        })
      }
    }),
  accountPhoneStatus: authenticatedProcedure.query(({ ctx }) =>
    accountPhoneStatus(ctx),
  ),
  requestAccountPhoneOtp: authenticatedProcedure
    .input(z.object({}).strict())
    .mutation(({ ctx }) => requestAccountPhoneOtp(ctx)),
  verifyAccountPhoneOtp: authenticatedProcedure
    .input(z.object({ code: z.string().regex(/^\d{6}$/) }).strict())
    .mutation(({ ctx, input }) => verifyAccountPhoneOtp(ctx, input.code)),
  phoneOtpAvailability: publicProcedure.query(() => ({
    enabled: isLocalPhoneAuth() || Boolean(readWhatsAppOtpConfig()),
  })),
  requestPhoneOtp: publicProcedure
    .input(requestPhoneOtpSchema)
    .mutation(async ({ ctx, input }) => {
      requireMobileLegalChoice(input)
      const local = isLocalPhoneAuth()
      const config = local ? null : readWhatsAppOtpConfig()
      if (!local && !config)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "WhatsApp sign-in is not available yet. Use another sign-in method.",
        })
      const network =
        ctx.privacyClientIp ?? ctx.clientIp ?? (local ? "local" : null)
      if (!network)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Phone verification is temporarily unavailable.",
        })
      try {
        const otp = await createPhoneOtp(ctx.db, input, network)
        if (config)
          await createWhatsAppOtpSender(config)({
            phone: otp.phone,
            code: otp.code,
          })
        return {
          phone: otp.phone,
          expiresAt: otp.expiresAt,
          devCode: local ? otp.code : null,
        }
      } catch (error) {
        if (error instanceof StoreLinkConflictError)
          throw new TRPCError({ code: "CONFLICT", message: error.message })
        throw new TRPCError({
          code: "BAD_REQUEST",
          cause: ruleRejectedError(
            new Error(
              error instanceof Error &&
                /^(Too many codes|Wait one minute|Choose an eligible|The Terms|Review the current)/.test(
                  error.message,
                )
                ? error.message
                : "We could not send the WhatsApp code. Try again later.",
            ),
          ),
        })
      }
    }),
  verifyPhoneOtp: publicProcedure
    .input(verifyPhoneOtpSchema)
    .mutation(async ({ ctx, input }) => {
      if (!isLocalPhoneAuth() && !readWhatsAppOtpConfig())
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "WhatsApp sign-in is not available yet.",
        })
      try {
        return await verifyPhoneOtp(ctx.db, input)
      } catch (error) {
        if (error instanceof StoreLinkConflictError)
          throw new TRPCError({ code: "CONFLICT", message: error.message })
        // ruleRejectedError keeps the message public; a bare BAD_REQUEST shows generic text.
        throw new TRPCError({
          code: "BAD_REQUEST",
          cause: ruleRejectedError(
            new Error(
              error instanceof Error &&
                /^(The code expired|Request a new verification|Too many incorrect|The verification code|Use your existing|The Terms changed|This code has already|Choose an eligible)/.test(
                  error.message,
                )
                ? error.message
                : "We could not verify this code. Try again.",
            ),
          ),
        })
      }
    }),
  verifyMobileOnboardingEmail: publicProcedure
    .input(
      z.object({ token: z.string().regex(/^ear_[A-Za-z0-9_-]{43}$/) }).strict(),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await ctx.db.$transaction(
          (tx) => verifyApprovedOnboardingEmail(tx, input.token),
          { maxWait: 10_000, timeout: 30_000 },
        )
      } catch (error) {
        onboardingFailure(error)
      }
    }),
  getMobileOnboarding: publicProcedure
    .input(z.object({ token: onboardingTokenSchema }).strict())
    .mutation(async ({ ctx, input }) => {
      try {
        const { session, data } = await readApprovedOnboarding(
          ctx.db,
          input.token,
        )
        return {
          expiresAt: session.expiresAt,
          emailVerified: Boolean(data.emailVerifiedAt),
          email: data.email,
          fullName: data.fullName,
          businessName: data.companyName ?? "",
          phone: data.phone ?? "",
          draft: data.draft ?? {},
        }
      } catch (error) {
        onboardingFailure(error)
      }
    }),
  saveMobileOnboardingDraft: publicProcedure
    .input(
      z
        .object({ token: onboardingTokenSchema, draft: onboardingDraftSchema })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await saveApprovedOnboardingDraft(ctx.db, input)
        return { saved: true }
      } catch (error) {
        onboardingFailure(error)
      }
    }),
  legalPublication: publicProcedure.query(() => {
    const publication = currentEffectiveLegalPublication()
    return publication
      ? {
          acceptanceRequired: !isLegalTestingEnvironment(),
          effective: true,
          signupAvailable: true,
          version: publication.version,
          effectiveDate: publication.effectiveDate,
        }
      : {
          acceptanceRequired: !isLegalTestingEnvironment(),
          effective: false,
          signupAvailable: isSignupAvailableForLegalPublication(false),
          version: null,
          effectiveDate: null,
        }
  }),
  signInMobilePassword: publicProcedure
    .input(mobilePasswordSignInSchema)
    .mutation(async ({ ctx, input }) => {
      const allowed = await consumeMobilePasswordAttempt(
        ctx.db,
        input.email,
      ).catch(() => false)
      if (!allowed)
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many sign-in attempts. Try again later.",
        })
      if (!(await isMobilePasswordEmailVerified(ctx.db, input.email))) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Invalid email or password, or the account is not verified.",
        })
      }
      const authenticated = await auth.api
        .signInEmail({
          body: input,
          headers: ctx.requestHeaders,
        })
        .catch(() => null)
      if (!authenticated?.user?.id || !authenticated.user.emailVerified) {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Invalid email or password, or the account is not verified.",
        })
      }
      try {
        return await createMobileSessionForVerifiedUser(
          ctx.db,
          authenticated.user.id,
        )
      } catch {
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Invalid email or password, or the account is not verified.",
        })
      }
    }),
  createMobileAppleChallenge: publicProcedure.mutation(async ({ ctx }) => {
    const clientIds = (process.env.APPLE_CLIENT_IDS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
    if (clientIds.length === 0 || !(await appleCredentialExchangeConfigured()))
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Apple sign-in is not configured. Use email sign-in.",
      })
    return createMobileAppleChallenge(ctx.db)
  }),
  verifyMobileApple: publicProcedure
    .input(
      verifyMobileGoogleSchema.safeExtend({
        challengeId: z.string().uuid(),
        authorizationCode: z.string().min(1).max(4096),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      requireMobileLegalChoice(input)
      const challenge = await getMobileAppleChallenge(ctx.db, input.challengeId)
      if (!challenge)
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Apple sign-in expired. Please try again.",
        })
      try {
        const profile = await verifyAppleIdToken({
          idToken: input.idToken,
          nonce: challenge.value,
        })
        const tokens = await exchangeAppleAuthorizationCode(
          input.authorizationCode,
          profile.aud,
        )
        const exchanged = await verifyAppleIdToken({
          idToken: tokens.idToken,
          nonce: challenge.value,
        })
        if (exchanged.sub !== profile.sub || exchanged.aud !== profile.aud)
          throw new Error("Apple authorization code identity mismatch.")
        return await ctx.db.$transaction(
          async (tx) => {
            await consumeMobileAppleChallenge(
              tx,
              input.challengeId,
              challenge.value,
            )
            return verifyMobileAppleIdentity(tx, {
              ...input,
              idToken: undefined,
              email: profile.email,
              providerAccountId: profile.sub,
              encryptedRefreshToken: tokens.encryptedRefreshToken,
              clientId: profile.aud,
            })
          },
          { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
        )
      } catch (error) {
        if (error instanceof StoreLinkConflictError)
          throw new TRPCError({ code: "CONFLICT", message: error.message })
        if (error instanceof OnboardingContinuationError)
          onboardingFailure(error)
        if (error instanceof MobileAccountNotFoundError)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: error.message,
          })
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message:
            "Apple sign-in could not be verified. Try again or use email sign-in.",
        })
      }
    }),
  getMobileAccessProfile: mobileEntryProcedure.query(async ({ ctx }) => {
    const age = await getCustomerAccountAgeStatus(ctx.db, ctx.session.user.id)
    if (!age.eligible)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Choose an eligible age range before opening your workspace.",
      })
    if (ctx.qaSessionScope) {
      if (
        !(await hasMobileAuthMembership(
          ctx.db,
          qaScopedMembershipWhere(ctx.session.user.id, ctx.qaSessionScope),
        ))
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Your selected QA business or Store is no longer available.",
        })
      return { hasBusinessAccess: true, hasCustomerHistory: false }
    }
    return getMobileAccessProfile(ctx.db, { userId: ctx.session.user.id })
  }),

  requestMobileOwnerOtp: publicProcedure
    .input(requestMobileOwnerOtpSchema)
    .mutation(async ({ ctx, input }) => {
      requireMobileLegalChoice(input)
      const otp = await (async () => {
        try {
          return await createMobileOwnerOtp(
            ctx.db,
            {
              ...input,
              showPreviewQaCode:
                ctx.requestHeaders.get("x-ewatrade-preview-qa-code") ===
                "inline",
            },
            ctx.privacyClientIp ?? ctx.clientIp ?? "unknown",
          )
        } catch (error) {
          if (error instanceof MobileOtpRateLimitError)
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              cause: ruleRejectedError(error),
            })
          if (error instanceof StoreLinkConflictError)
            throw new TRPCError({ code: "CONFLICT", message: error.message })
          if (error instanceof OnboardingContinuationError)
            onboardingFailure(error)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "We could not create the verification code.",
          })
        }
      })()

      if (
        !otp.deliverySuppressed &&
        !otp.previewQaCode &&
        shouldDispatchMobileOwnerOtpEmail()
      ) {
        const managedEmailEnv = await getQaPolicyEnvironment()
        const emailMessages = (() => {
          try {
            return createMobileOwnerOtpEmailMessages({
              env: managedEmailEnv,
              code: otp.code,
              email: otp.email,
              expiresAt: otp.expiresAt,
              mode: input.mode,
            })
          } catch {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "We could not send the verification email. Try again.",
            })
          }
        })()
        const results = await dispatchEmailMessages(emailMessages)
        const failedResult = results.find(
          (result) => result.status === "failed",
        )

        if (failedResult) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "We could not send the verification email. Try again.",
          })
        }
      }

      return {
        previewQaCode: otp.previewQaCode ?? null,
        devCode:
          !otp.deliverySuppressed && shouldUseFixedMobileOwnerOtp(process.env)
            ? otp.code
            : null,
        email: otp.email,
        expiresAt: otp.expiresAt,
      }
    }),

  verifyMobileOwnerOtp: publicProcedure
    .input(verifyMobileOwnerOtpSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        const result = await ctx.db.$transaction(
          async (tx) => {
            try {
              return { session: await verifyMobileOwnerOtp(tx, input) }
            } catch (error) {
              // Commit bad-guess counters. Throwing inside the callback would roll them back.
              if (error instanceof MobileOtpAttemptError)
                return { attemptError: error.message }
              throw error
            }
          },
          { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
        )
        if ("attemptError" in result)
          throw new TRPCError({
            code: "BAD_REQUEST",
            cause: ruleRejectedError(new Error(result.attemptError)),
          })
        return result.session
      } catch (error) {
        if (error instanceof TRPCError) throw error
        if (error instanceof StoreLinkConflictError)
          throw new TRPCError({ code: "CONFLICT", message: error.message })
        if (error instanceof OnboardingContinuationError)
          onboardingFailure(error)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Unable to verify this code.",
        })
      }
    }),

  verifyMobileGoogle: publicProcedure
    .input(verifyMobileGoogleSchema)
    .mutation(async ({ ctx, input }) => {
      requireMobileLegalChoice(input)
      const profile = await verifyGoogleIdToken({ idToken: input.idToken })

      try {
        return await ctx.db.$transaction(
          (tx) =>
            verifyMobileGoogleIdentity(tx, {
              accessToken: input.accessToken,
              ageBand: input.ageBand,
              addressLine1: input.addressLine1,
              businessProfileKey: input.businessProfileKey,
              businessProfileVersion: input.businessProfileVersion,
              businessName: input.businessName,
              requestedSlug: input.requestedSlug,
              city: input.city,
              countryCode: input.countryCode,
              currencyCode: input.currencyCode,
              region: input.region,
              email: profile.email,
              idToken: input.idToken,
              image: profile.picture,
              legalVersion: input.legalVersion,
              acceptedTerms: input.acceptedTerms,
              acknowledgedPrivacyNotice: input.acknowledgedPrivacyNotice,
              mode: input.mode,
              name: input.name ?? profile.name,
              operatingModel: input.operatingModel,
              orderChannels: input.orderChannels,
              otherBusinessDescription: input.otherBusinessDescription,
              phone: input.phone,
              providerAccountId: profile.sub,
              teamSize: input.teamSize,
            }),
          { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 },
        )
      } catch (error) {
        if (error instanceof StoreLinkConflictError)
          throw new TRPCError({ code: "CONFLICT", message: error.message })
        if (error instanceof OnboardingContinuationError)
          onboardingFailure(error)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Unable to complete Google sign-in.",
        })
      }
    }),
})
