import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import { connectedBankingSourceFingerprint } from "../../connected-banking-vault"
import { isConnectedBankingEnabledForTenant } from "../connected-banking-launch-gate"
import { lockFinanceBook } from "../finance/access"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
  lockConnectedBankingActor,
} from "./access"
import { ConnectedBankingDomainError, connectedBankingRefusal } from "./errors"

type Reader = Pick<
  Prisma.TransactionClient,
  | "bankConnection"
  | "connectedBankFinanceLink"
  | "financeAccount"
  | "financeBook"
>
type ConnectionScope = { connectionId: string; connectionVersion: number }
export type ConnectedFinanceSource = {
  tenantId: string
  provider: "KUDA" | "MONNIFY"
  environment: "TEST" | "LIVE"
  sourceFingerprint: string
}

const accountSelect = { id: true, name: true, code: true } as const
const bookSelect = { id: true, currencyCode: true, timezone: true } as const

export function connectedFinanceTenantScope(actorUserId: string) {
  return {
    isActive: true,
    dataClassification: "LIVE",
    qaPurgeStartedAt: null,
    users: {
      some: {
        userId: actorUserId,
        status: "ACTIVE",
        role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
      },
    },
  } satisfies Prisma.TenantWhereInput
}

export function assertConnectedFinanceAccess(actor: ConnectedBankingActor) {
  if (!isConnectedBankingEnabledForTenant(actor.tenantId))
    throw connectedBankingRefusal.notFound()
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
}

export function connectedFinanceEnvironmentMatches(
  environment: "TEST" | "LIVE",
) {
  return (environment === "LIVE") === (process.env.APP_ENV === "production")
}

function sourceWhere(source: ConnectedFinanceSource) {
  const { tenantId, provider, environment, sourceFingerprint } = source
  return {
    tenantId_provider_environment_sourceFingerprint: {
      tenantId,
      provider,
      environment,
      sourceFingerprint,
    },
  }
}

const normalizeBankName = (value: string | null) =>
  value?.trim().toLowerCase().replace(/\s+/g, " ")

export function financeAccountMatchesBankSource(
  source: ConnectedFinanceSource,
  account: { bankName: string | null; bankAccountNumber: string | null },
  verifiedBankName: string | null,
) {
  const exact = account.bankAccountNumber?.trim()
  const bankName = normalizeBankName(verifiedBankName)
  if (
    !bankName ||
    normalizeBankName(account.bankName) !== bankName ||
    !exact ||
    !/^\d{10}$/.test(exact)
  )
    return false
  try {
    return (
      connectedBankingSourceFingerprint({
        provider: source.provider,
        environment: source.environment,
        providerSourceId: exact,
      }) === source.sourceFingerprint
    )
  } catch {
    throw new ConnectedBankingDomainError(
      "VAULT_UNAVAILABLE",
      "Bank source identity cannot be checked right now.",
    )
  }
}

export async function readConnectedFinanceSourceLink(
  db: Reader,
  source: ConnectedFinanceSource,
) {
  return db.connectedBankFinanceLink.findUnique({
    where: sourceWhere(source),
    select: {
      id: true,
      revision: true,
      bookId: true,
      bankAccountId: true,
      book: { select: bookSelect },
      connection: { select: { bankName: true } },
      bankAccount: {
        select: {
          ...accountSelect,
          archivedAt: true,
          purpose: true,
          kind: true,
          bankAccountNumber: true,
          bankName: true,
        },
      },
    },
  })
}

export function publicConnectedFinanceLink(
  link: Awaited<ReturnType<typeof readConnectedFinanceSourceLink>>,
) {
  if (!link?.bankAccount) return null
  const { id, name, code } = link.bankAccount
  return {
    id: link.id,
    revision: link.revision,
    bookId: link.bookId,
    account: { id, name, code },
  }
}

async function readConnection(
  db: Reader,
  actor: ConnectedBankingActor,
  input: ConnectionScope,
) {
  const row = await db.bankConnection.findFirst({
    where: {
      id: input.connectionId,
      tenantId: actor.tenantId,
      tenant: connectedFinanceTenantScope(actor.actorUserId),
    },
    select: {
      id: true,
      tenantId: true,
      connectionVersion: true,
      status: true,
      provider: true,
      environment: true,
      providerSourceFingerprint: true,
      accountNumberSuffix: true,
      bankName: true,
    },
  })
  if (!row) throw connectedBankingRefusal.notFound()
  if (row.connectionVersion !== input.connectionVersion)
    throw connectedBankingRefusal.stale()
  if (
    !row.providerSourceFingerprint ||
    !connectedFinanceEnvironmentMatches(row.environment)
  )
    throw connectedBankingRefusal.notConnected()
  const source = {
    tenantId: row.tenantId,
    provider: row.provider,
    environment: row.environment,
    sourceFingerprint: row.providerSourceFingerprint,
  }
  return { row, source }
}

async function readLinkView(
  db: Reader,
  actor: ConnectedBankingActor,
  input: ConnectionScope,
) {
  const { row, source } = await readConnection(db, actor, input)
  const [link, book] = await Promise.all([
    readConnectedFinanceSourceLink(db, source),
    db.financeBook.findUnique({
      where: {
        tenantId_currencyCode: {
          tenantId: actor.tenantId,
          currencyCode: "NGN",
        },
      },
      select: bookSelect,
    }),
  ])
  const candidates =
    book && row.status === "CONNECTED" && row.accountNumberSuffix
      ? await db.financeAccount.findMany({
          where: {
            bookId: book.id,
            archivedAt: null,
            kind: "ASSET",
            purpose: "BANK",
            bankAccountNumber: { endsWith: row.accountNumberSuffix },
          },
          orderBy: [{ code: "asc" }, { id: "asc" }],
          select: { ...accountSelect, bankAccountNumber: true, bankName: true },
          take: 101,
        })
      : []
  return {
    ...input,
    book,
    mappingRevision: link?.revision ?? null,
    link: publicConnectedFinanceLink(link),
    accounts:
      candidates.length > 100
        ? []
        : candidates
            .filter((account) =>
              financeAccountMatchesBankSource(source, account, row.bankName),
            )
            .map(({ id, name, code }) => ({ id, name, code })),
  }
}

export async function listConnectedBankFinanceAccounts(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: ConnectionScope,
) {
  assertConnectedFinanceAccess(actor)
  return readLinkView(db, actor, input)
}

/** The banking-only form needs no Finance record or account details. */
export async function hasConnectedBankFinanceLink(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: ConnectionScope,
) {
  assertConnectedFinanceAccess(actor)
  const { source } = await readConnection(db, actor, input)
  const link = await db.connectedBankFinanceLink.findUnique({
    where: sourceWhere(source),
    select: { bankAccountId: true },
  })
  return { linked: Boolean(link?.bankAccountId) }
}

export async function setConnectedBankFinanceLink(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  input: ConnectionScope & {
    bankAccountId: string | null
    expectedRevision: number | null
  },
) {
  assertConnectedFinanceAccess(actor)
  try {
    return await runInOwnTransaction(db, async (tx) => {
      await lockConnectedBankingActor(
        tx,
        actor,
        CONNECTED_BANKING_FINANCE_ROLES,
      )
      const scope = {
        connectionId: input.connectionId,
        connectionVersion: input.connectionVersion,
      }
      const book = await tx.financeBook.findUnique({
        where: {
          tenantId_currencyCode: {
            tenantId: actor.tenantId,
            currencyCode: "NGN",
          },
        },
        select: { id: true },
      })
      if (!book)
        throw new ConnectedBankingDomainError(
          "BAD_REQUEST",
          "Create a naira Finance Book before linking an account.",
        )
      await lockFinanceBook(tx, { ...actor, bookId: book.id })
      await tx.$queryRaw`SELECT "id" FROM "BankConnection" WHERE "tenantId"=${actor.tenantId} AND "id"=${input.connectionId} FOR UPDATE`
      const { row, source } = await readConnection(tx, actor, scope)
      const current = await readConnectedFinanceSourceLink(tx, source)
      if ((current?.revision ?? null) !== input.expectedRevision)
        throw new ConnectedBankingDomainError(
          "STALE_CONNECTION",
          "The Finance link changed. Refresh this account.",
        )

      if (input.bankAccountId !== null) {
        if (row.status !== "CONNECTED")
          throw connectedBankingRefusal.notConnected()
        await tx.$queryRaw`SELECT "id" FROM "FinanceAccount" WHERE "bookId"=${book.id} AND "id"=${input.bankAccountId} FOR SHARE`
        const account = await tx.financeAccount.findFirst({
          where: {
            id: input.bankAccountId,
            bookId: book.id,
            archivedAt: null,
            kind: "ASSET",
            purpose: "BANK",
          },
          select: { id: true, bankAccountNumber: true, bankName: true },
        })
        if (
          !account ||
          !financeAccountMatchesBankSource(source, account, row.bankName)
        )
          throw new ConnectedBankingDomainError(
            "SOURCE_MISMATCH",
            "Choose a Finance account with the same verified bank name and account number.",
          )
      }
      if (input.bankAccountId === (current?.bankAccountId ?? null))
        return readLinkView(tx, actor, scope)

      const mapping = {
        ...scope,
        bookId: book.id,
        bankAccountId: input.bankAccountId,
        activeAccountKey: input.bankAccountId
          ? `${book.id}:${input.bankAccountId}`
          : null,
        updatedByUserId: actor.actorUserId,
      }
      await tx.connectedBankFinanceLink.upsert({
        where: sourceWhere(source),
        create: { ...source, ...mapping },
        update: { ...mapping, revision: { increment: 1 } },
        select: { id: true },
      })
      return readLinkView(tx, actor, scope)
    })
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ConnectedBankingDomainError(
        "SOURCE_ALREADY_CONNECTED",
        "This Finance account already has a connected source.",
      )
    throw error
  }
}
