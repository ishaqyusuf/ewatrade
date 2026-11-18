import {
  type LegalRuntimeEnvironment,
  currentEffectiveLegalPublication,
  isLegalTestingEnvironment,
} from "@ewatrade/utils/legal-approval"

import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import { StoreConversationError } from "./store-conversations-core"

type DbClient = PrismaClient | Prisma.TransactionClient
type EffectivePublication = NonNullable<
  ReturnType<typeof currentEffectiveLegalPublication>
>

/**
 * A customer account must have agreed to the Terms once before posting. The app
 * records that agreement when the customer first sends under the "By sending,
 * you agree" line. Any version counts: a new version is announced, not
 * re-collected in the app. Staff are covered by their business's sign-up.
 */
export async function assertAccountStoreConversationTermsAccepted(
  db: DbClient,
  userId: string,
  publication: EffectivePublication | null = currentEffectiveLegalPublication(),
  env: LegalRuntimeEnvironment = process.env,
) {
  if (isLegalTestingEnvironment(env)) return
  if (!publication) {
    throw new StoreConversationError(
      "NOT_READY",
      "Messaging is paused until the EwaTrade Terms are approved and effective. You can still read or report conversations.",
    )
  }
  const acceptance = await db.legalAcceptance.findFirst({
    where: { userId },
    select: { id: true },
  })
  if (!acceptance) {
    throw new StoreConversationError(
      "NOT_READY",
      "Agree to the EwaTrade Terms before posting in this Store conversation.",
    )
  }
}
