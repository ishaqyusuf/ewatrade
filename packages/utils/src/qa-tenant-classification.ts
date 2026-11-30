import type { QaPolicyEntry } from "./qa-policy"
import { managedQaIdentity } from "./qa-policy-server"

export type QaTenantClassificationFailure =
  | "qa_identity_unavailable"
  | "qa_phone_reserved"

export class QaTenantClassificationError extends Error {
  readonly code: QaTenantClassificationFailure

  constructor(code: QaTenantClassificationFailure) {
    super(
      code === "qa_phone_reserved"
        ? "This phone belongs to a QA identity. Sign up with its QA email instead."
        : "QA identity check is unavailable. Try again shortly.",
    )
    this.code = code
    this.name = "QaTenantClassificationError"
  }
}

type ResolveIdentity = (input: {
  email?: string | null
  phone?: string | null
  userId?: string | null
}) => Promise<QaPolicyEntry | null>

/**
 * One rule for every surface that creates a business (web signup, mobile
 * signup, mobile/dashboard "new business"): the business is QA only when the
 * managed QA policy binds this person by exact email domain, a phone the
 * server has verified, or the account itself. An unverified phone that
 * belongs to a QA entry is refused rather than quietly creating a live
 * business that the same person's verified login would later treat as QA.
 */
export async function resolveNewTenantQaSourceDomain(
  input: {
    email: string
    phone?: string | null
    phoneVerified: boolean
    userId?: string | null
  },
  resolveIdentity: ResolveIdentity = managedQaIdentity,
): Promise<string | null> {
  const email = input.email.trim().toLowerCase()
  const phone = input.phone?.trim() || null
  let entry: QaPolicyEntry | null
  try {
    entry = await resolveIdentity({
      email,
      phone,
      userId: input.userId ?? null,
    })
  } catch {
    throw new QaTenantClassificationError("qa_identity_unavailable")
  }
  if (!entry) return null
  const emailDomain = email.slice(email.lastIndexOf("@") + 1)
  const proven =
    entry.qa === emailDomain ||
    (input.phoneVerified && !!phone && entry.phone === phone) ||
    (!!input.userId && entry.accountId === input.userId)
  if (!proven) throw new QaTenantClassificationError("qa_phone_reserved")
  return entry.qa
}

/** Tenant columns written at creation; identical for web and mobile. */
export function qaTenantClassificationData(
  qaSourceDomain: string | null,
  now = new Date(),
) {
  return qaSourceDomain
    ? {
        dataClassification: "QA" as const,
        qaSourceDomain,
        qaMarkedAt: now,
      }
    : {
        dataClassification: "LIVE" as const,
        qaSourceDomain: null,
        qaMarkedAt: null,
      }
}
