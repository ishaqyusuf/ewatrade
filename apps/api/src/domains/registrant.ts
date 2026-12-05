import { upsertDomainRegistrantProfile } from "@ewatrade/db/queries"
import { encryptRegistrant, maskEmail } from "@ewatrade/domains"
import type { z } from "zod"

import type { domainRegistrantSchema } from "../schemas/domains"

type Db = Parameters<typeof upsertDomainRegistrantProfile>[0]

/** Shared by `domains.saveRegistrantProfile` and `domainIntent.saveRegistrant`. */
export async function saveDomainRegistrant(
  db: Db,
  tenantId: string,
  input: z.infer<typeof domainRegistrantSchema>,
) {
  const profile = await upsertDomainRegistrantProfile(db, {
    consentVersion: input.consentVersion,
    consentedAt: new Date(),
    countryCode: input.countryCode,
    displayName: `${input.firstName} ${input.lastName}`.trim(),
    encryptedPayload: encryptRegistrant(input),
    maskedEmail: maskEmail(input.email),
    tenantId,
  })

  return {
    ...profile,
    consentedAt: profile.consentedAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  }
}
