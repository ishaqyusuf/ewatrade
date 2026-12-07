import { createHmac } from "node:crypto"
import { type Prisma, prisma } from "@ewatrade/db"
import { isAccountPrivacyAccessBlocked } from "@ewatrade/db/account-privacy-access"
import { isLegalSignupSessionBlocked } from "@ewatrade/db/legal-session-access"
import { normalizeHostname, stripPort } from "@ewatrade/utils"
import { compare } from "bcryptjs"
import type { BetterAuthOptions } from "better-auth"
import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { APIError } from "better-auth/api"
import { hashPassword, verifyPassword } from "better-auth/crypto"
import { nextCookies } from "better-auth/next-js"
import { emailOTP } from "better-auth/plugins"

export * from "./roles"

/** Same hash Better Auth stores for email + password sign-in (credential account). */
export async function hashAccountPassword(password: string) {
  return hashPassword(password)
}

type InitAuthOptions = {
  baseUrl?: string
  productionUrl?: string
  secret?: string
}

function splitEnvList(value: string | null | undefined) {
  return (
    value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  )
}

function uniq(values: Array<string | null | undefined>) {
  return [...new Set(values.filter(Boolean))] as string[]
}

function getPlatformDomain() {
  return (
    process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ??
    process.env.PLATFORM_DOMAIN ??
    "ewatrade.com"
  )
}

function getAuthSecret() {
  const secret = process.env.BETTER_AUTH_SECRET ?? process.env.AUTH_SECRET

  if (secret?.trim()) {
    return secret.trim()
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET is required in production.")
  }

  return "ewatrade-dev-better-auth-secret"
}

function getDefaultBaseUrl() {
  return (
    process.env.BETTER_AUTH_URL ??
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:3095"
  )
}

function getDefaultProductionUrl(platformDomain = getPlatformDomain()) {
  return (
    process.env.BETTER_AUTH_PRODUCTION_URL ??
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    `https://api.${stripPort(platformDomain)}`
  )
}

function getCookieDomain(platformDomain = getPlatformDomain()) {
  const hostname = stripPort(normalizeHostname(platformDomain))

  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.endsWith(".localhost")
  ) {
    return null
  }

  return hostname.startsWith(".") ? hostname : `.${hostname}`
}

export function getAuthCookieDomain() {
  return getCookieDomain()
}

function getAuthCookieNames() {
  const secure = getDefaultBaseUrl().startsWith("https://")
  const prefix = secure ? "__Secure-" : ""
  return {
    sessionData: `${prefix}better-auth.session_data`,
    sessionToken: `${prefix}better-auth.session_token`,
  }
}

function serializeCookie(
  name: string,
  value: string,
  input: { expires?: Date; maxAge: number },
) {
  const cookieDomain = getCookieDomain()
  const secure = name.startsWith("__Secure-")
  return [
    `${name}=${value}`,
    `Max-Age=${Math.max(0, Math.floor(input.maxAge))}`,
    cookieDomain ? `Domain=${cookieDomain}` : null,
    "Path=/",
    input.expires ? `Expires=${input.expires.toUTCString()}` : null,
    "HttpOnly",
    secure ? "Secure" : null,
    "SameSite=Lax",
  ]
    .filter(Boolean)
    .join("; ")
}

function signCookieValue(value: string, secret: string) {
  const signature = createHmac("sha256", secret).update(value).digest("base64")
  return encodeURIComponent(`${value}.${signature}`)
}

export function createBetterAuthSessionCookieHeaders(input: {
  expiresAt: Date
  token: string
}) {
  const names = getAuthCookieNames()
  const maxAge = Math.max(
    0,
    Math.floor((input.expiresAt.getTime() - Date.now()) / 1000),
  )
  return [
    serializeCookie(
      names.sessionToken,
      signCookieValue(input.token, getAuthSecret()),
      { expires: input.expiresAt, maxAge },
    ),
    serializeCookie(names.sessionData, "", { maxAge: 0 }),
  ]
}

export function clearBetterAuthSessionCookieHeaders() {
  const names = getAuthCookieNames()
  return [
    serializeCookie(names.sessionToken, "", { maxAge: 0 }),
    serializeCookie(names.sessionData, "", { maxAge: 0 }),
  ]
}

function toOrigin(value: string | null | undefined) {
  if (!value?.trim()) {
    return null
  }

  try {
    return new URL(value).origin
  } catch {
    const hostname = normalizeHostname(value)
    if (!hostname) return null

    return `https://${hostname}`
  }
}

function getTrustedOrigins(input: {
  baseUrl: string
  productionUrl: string
  request?: Request
}) {
  const platformDomain = stripPort(getPlatformDomain())
  const requestOrigin = input.request?.headers.get("origin") ?? null
  const requestUrlOrigin = input.request?.url
    ? new URL(input.request.url).origin
    : null

  return uniq([
    "http://localhost:3092",
    "http://localhost:3094",
    "http://localhost:3095",
    "http://127.0.0.1:3092",
    "http://127.0.0.1:3094",
    "http://127.0.0.1:3095",
    toOrigin(input.baseUrl),
    toOrigin(input.productionUrl),
    toOrigin(platformDomain),
    process.env.NEXT_PUBLIC_MARKETING_URL,
    process.env.NEXT_PUBLIC_DASHBOARD_URL,
    process.env.NEXT_PUBLIC_API_URL,
    process.env.MARKETING_URL,
    process.env.DASHBOARD_URL,
    process.env.API_URL,
    requestUrlOrigin,
    requestOrigin,
    ...splitEnvList(process.env.BETTER_AUTH_TRUSTED_ORIGINS),
    ...splitEnvList(process.env.ALLOWED_API_ORIGINS),
  ]).map((origin) => origin.replace(/\/$/, ""))
}

function isLegacyBcryptHash(hash: string) {
  return /^\$2[aby]\$/.test(hash)
}

export function parseCookieHeader(cookieHeader: string | null | undefined) {
  if (!cookieHeader) {
    return new Map<string, string>()
  }

  return new Map(
    cookieHeader
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separatorIndex = part.indexOf("=")
        return [part.slice(0, separatorIndex), part.slice(separatorIndex + 1)]
      }),
  )
}

function createAuthConfig(options: InitAuthOptions = {}) {
  const platformDomain = getPlatformDomain()
  const baseUrl = options.baseUrl ?? getDefaultBaseUrl()
  const productionUrl =
    options.productionUrl ?? getDefaultProductionUrl(platformDomain)
  const cookieDomain = getCookieDomain(platformDomain)

  const config = {
    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),
    baseURL: baseUrl,
    secret: options.secret ?? getAuthSecret(),
    user: {
      additionalFields: {
        firstName: {
          required: false,
          type: "string",
        },
        lastName: {
          required: false,
          type: "string",
        },
        displayName: {
          required: false,
          type: "string",
        },
        avatarUrl: {
          required: false,
          type: "string",
        },
        phone: {
          required: false,
          type: "string",
        },
        isPlatformAdmin: {
          defaultValue: false,
          required: false,
          type: "boolean",
        },
      },
    },
    session: {
      cookieCache: {
        enabled: false,
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (await isAccountPrivacyAccessBlocked(prisma, session.userId)) {
              throw new APIError("FORBIDDEN", {
                message: "This account is being closed.",
              })
            }
            if (await isLegalSignupSessionBlocked(prisma, session.userId)) {
              throw new APIError("FORBIDDEN", {
                message: "Account setup is incomplete. Contact support.",
              })
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      password: {
        hash: hashPassword,
        async verify({ hash, password }) {
          if (isLegacyBcryptHash(hash)) {
            return compare(password, hash)
          }

          return verifyPassword({ hash, password })
        },
      },
    },
    advanced: {
      database: { joins: true },
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      },
      ...(cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: cookieDomain,
            },
          }
        : {}),
    },
    plugins: [nextCookies()],
    trustedOrigins: (request) =>
      getTrustedOrigins({
        baseUrl,
        productionUrl,
        request,
      }),
  } satisfies BetterAuthOptions

  return config
}

export function initAuth(options: InitAuthOptions = {}) {
  return betterAuth(createAuthConfig(options))
}

/** Recovery is exposed only by the dashboard's two narrow POST routes. */
export function initPasswordRecoveryAuth(options: {
  baseUrl: string
  database?: Prisma.TransactionClient
  sendResetPassword: NonNullable<
    NonNullable<BetterAuthOptions["emailAndPassword"]>["sendResetPassword"]
  >
}) {
  const config = createAuthConfig({ baseUrl: options.baseUrl })
  return betterAuth({
    ...config,
    database: prismaAdapter(options.database ?? prisma, {
      provider: "postgresql",
    }),
    plugins: [],
    trustedOrigins: [new URL(options.baseUrl).origin],
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      ...config.emailAndPassword,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 15 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: options.sendResetPassword,
    },
  })
}

export function initStaffOnboardingAuth(
  sendVerificationOTP: (input: {
    email: string
    otp: string
    type: string
  }) => Promise<void>,
) {
  const onboardingAuth = betterAuth({
    ...createAuthConfig(),
    plugins: [
      emailOTP({
        sendVerificationOTP,
        disableSignUp: true,
        storeOTP: "hashed",
        expiresIn: 300,
        allowedAttempts: 3,
      }),
    ],
  })
  return {
    api: {
      async createVerificationOTP(input: {
        body: { email: string; type: "sign-in" }
      }): Promise<string> {
        return onboardingAuth.api.createVerificationOTP(input)
      },
      async setPassword(input: {
        body: { newPassword: string }
        headers: Headers
      }): Promise<void> {
        await onboardingAuth.api.setPassword(input)
      },
      async sendVerificationOTP(input: {
        body: { email: string; type: "sign-in" }
        headers: Headers
      }): Promise<void> {
        await onboardingAuth.api.sendVerificationOTP(input)
      },
      async checkVerificationOTP(input: {
        body: { email: string; type: "sign-in"; otp: string }
        headers: Headers
      }): Promise<void> {
        await onboardingAuth.api.checkVerificationOTP(input)
      },
      async signInEmailOTP(input: {
        body: { email: string; otp: string }
        headers: Headers
        returnHeaders: true
      }): Promise<{ response: { user: { id: string } }; headers: Headers }> {
        const result = await onboardingAuth.api.signInEmailOTP(input)
        return {
          response: { user: { id: result.response.user.id } },
          headers: result.headers,
        }
      },
    },
  }
}

export const auth = initAuth()

export type Auth = ReturnType<typeof initAuth>
export type Session = Auth["$Infer"]["Session"]
