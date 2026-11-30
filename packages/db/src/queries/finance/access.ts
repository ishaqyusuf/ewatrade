import type { Prisma } from "../../../generated/prisma/client"
import { assertFinanceManagerSnapshot } from "./manager-snapshot"
import { FinanceError } from "./rules"

export type FinanceActor = { tenantId: string; actorUserId: string }

export async function assertFinanceManager(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  input: FinanceActor,
) {
  // One statement: the Membership row lock is retained until commit so a
  // concurrent revocation cannot pass between the permission decision and a
  // financial effect. Under Read Committed, FOR SHARE re-reads a concurrently
  // changed Membership row after the lock wait, so role/status are current.
  return assertFinanceManagerSnapshot(tx, input)
}

export async function lockFinanceBook(
  tx: Prisma.TransactionClient,
  input: FinanceActor & { bookId: string },
) {
  const rows = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM "FinanceBook" WHERE id = ${input.bookId} AND "tenantId" = ${input.tenantId} FOR UPDATE`
  await assertFinanceManager(tx, input)
  const row = rows[0]
  if (!row) throw new FinanceError("NOT_FOUND", "Financial book not found.")
  const book = await tx.financeBook.findUniqueOrThrow({
    where: { id: row.id },
  })
  return book
}
