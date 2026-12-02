import { createHash } from "node:crypto"
import { reservationCommitImpact } from "./reservation-commit-impact"

import {
  EXACT_CANONICAL_MAX_SCALE,
  addExactDecimals,
  compareExactDecimals,
  floorExactDecimalQuotient,
  multiplyExactDecimals,
  parseExactDecimal,
  subtractExactDecimals,
} from "@ewatrade/utils/exact-decimal"

import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import {
  CatalogRecordStatus,
  InventoryUnitStockBehavior,
  StockBalanceKind,
  StockCustodyType,
  StockOperationType,
  StockReservationStatus,
  UnitConfigurationStatus,
} from "../../generated/prisma/enums"
import {
  businessAlertPushScope,
  recordStockThresholdAlertInTransaction,
} from "./business-alerts"
import { CatalogError } from "./catalog"
import { recordReservationCommitValuationInTransaction } from "./finance/valuation-reservations"
import { lockInventoryFinancialStore } from "./inventory-finance-locks"

type InventoryDb = Prisma.TransactionClient | PrismaClient

function stableJson(value: unknown): string {
  if (value === undefined || value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null"
  }
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`
}

function payloadHash(value: unknown) {
  return createHash("sha256").update(stableJson(value)).digest("hex")
}

function assertSchemaVersion(schemaVersion: number) {
  if (schemaVersion !== 1) {
    throw new CatalogError(
      "INVALID_CATALOG_ITEM",
      "CLIENT_SCHEMA_UNSUPPORTED: inventory commands require schema version 1.",
    )
  }
}

async function resolveOfferingInventory(
  db: InventoryDb,
  input: { offeringId: string; storeId: string; tenantId: string },
  options: { createBalanceSource: boolean } = { createBalanceSource: true },
) {
  const offering = await db.sellableOffering.findFirst({
    include: {
      productUnitOffering: {
        include: {
          inventoryUnit: {
            include: {
              configurationVersion: {
                include: {
                  units: true,
                  product: {
                    include: {
                      currentUnitConfiguration: {
                        include: { units: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      storeAvailability: {
        where: { storeId: input.storeId },
      },
      variant: true,
    },
    where: {
      id: input.offeringId,
      status: CatalogRecordStatus.ACTIVE,
      tenantId: input.tenantId,
    },
  })
  if (!offering?.productUnitOffering) {
    throw new CatalogError(
      "OFFERING_UNAVAILABLE",
      "An active Product Unit Offering is required for inventory.",
    )
  }
  if (!offering.storeAvailability[0]?.isAvailable) {
    throw new CatalogError(
      "OFFERING_UNAVAILABLE",
      "This Offering is not available at the selected Store.",
    )
  }

  const enteredUnit = offering.productUnitOffering.inventoryUnit
  const configuration = enteredUnit.configurationVersion
  const product = configuration.product
  if (
    configuration.status !== UnitConfigurationStatus.CURRENT ||
    product.currentUnitConfigurationVersionId !== configuration.id
  ) {
    throw new CatalogError(
      "STALE_CONFIGURATION",
      "The Offering does not use the Product's Current unit configuration.",
    )
  }

  const usesSharedPool =
    enteredUnit.stockBehavior !== InventoryUnitStockBehavior.PACKAGED_STOCK
  const balanceUnit = usesSharedPool
    ? configuration.units.find(
        (unit) =>
          unit.stockBehavior === InventoryUnitStockBehavior.CANONICAL_SHARED,
      )
    : enteredUnit
  if (!balanceUnit) {
    throw new CatalogError(
      "INVALID_UNIT_CONFIGURATION",
      "The Current configuration has no Canonical Inventory Unit.",
    )
  }

  const balanceKey = {
    custodyReferenceId: "",
    custodyType: StockCustodyType.STORE,
    inventoryUnitId: balanceUnit.id,
    storeId: input.storeId,
    variantId: offering.variantId,
  }
  const balance = options.createBalanceSource
    ? await db.stockBalanceSource.upsert({
        create: {
          inventoryUnitId: balanceUnit.id,
          kind: usesSharedPool
            ? StockBalanceKind.SHARED_POOL
            : StockBalanceKind.PACKAGED_STOCK,
          productId: product.id,
          storeId: input.storeId,
          tenantId: input.tenantId,
          variantId: offering.variantId,
        },
        update: {},
        where: {
          storeId_variantId_inventoryUnitId_custodyType_custodyReferenceId:
            balanceKey,
        },
      })
    : await db.stockBalanceSource.findUnique({
        where: {
          storeId_variantId_inventoryUnitId_custodyType_custodyReferenceId:
            balanceKey,
        },
      })
  if (!balance || balance.tenantId !== input.tenantId) {
    throw new CatalogError(
      "OFFERING_UNAVAILABLE",
      "Tracked availability requires an existing Store balance source.",
    )
  }

  return { balance, configuration, enteredUnit, offering, usesSharedPool }
}

function balanceAvailable(balance: {
  onHandQuantity: { toString(): string }
  reservedQuantity: { toString(): string }
}) {
  return subtractExactDecimals(
    balance.onHandQuantity.toString(),
    balance.reservedQuantity.toString(),
  )
}

function serializeReservation(
  reservation: Prisma.StockReservationGetPayload<Record<string, never>>,
) {
  return {
    balanceRevisionSnapshot: reservation.balanceRevisionSnapshot,
    balanceSourceId: reservation.balanceSourceId,
    canonicalQuantity: reservation.canonicalQuantity.toString(),
    clientReservationId: reservation.clientReservationId,
    committedAt: reservation.committedAt,
    configurationVersionId: reservation.configurationVersionId,
    enteredInventoryUnitId: reservation.enteredInventoryUnitId,
    enteredQuantity: reservation.enteredQuantity.toString(),
    expiresAt: reservation.expiresAt,
    id: reservation.id,
    offeringId: reservation.offeringId,
    releasedAt: reservation.releasedAt,
    status:
      reservation.status === StockReservationStatus.ACTIVE
        ? ("active" as const)
        : reservation.status === StockReservationStatus.COMMITTED
          ? ("committed" as const)
          : reservation.status === StockReservationStatus.EXPIRED
            ? ("expired" as const)
            : ("released" as const),
    storeId: reservation.storeId,
    unitFactorSnapshot: reservation.unitFactorSnapshot.toString(),
  }
}

export async function getCatalogOfferingAvailability(
  db: InventoryDb,
  input: { offeringId: string; storeId: string; tenantId: string },
) {
  const resolved = await resolveOfferingInventory(db, input)
  const availableBalanceQuantity = balanceAvailable(resolved.balance)
  const availableOfferingQuantity = resolved.usesSharedPool
    ? floorExactDecimalQuotient(
        availableBalanceQuantity,
        resolved.enteredUnit.factor.toString(),
        resolved.enteredUnit.transactionScale,
      )
    : parseExactDecimal(availableBalanceQuantity, {
        maxScale: resolved.enteredUnit.transactionScale,
      })

  return {
    availableBalanceQuantity,
    availableOfferingQuantity,
    balanceSourceId: resolved.balance.id,
    balanceUnitId: resolved.balance.inventoryUnitId,
    configurationVersionId: resolved.configuration.id,
    enteredInventoryUnitId: resolved.enteredUnit.id,
    factor: resolved.enteredUnit.factor.toString(),
    offeringId: resolved.offering.id,
    onHandQuantity: resolved.balance.onHandQuantity.toString(),
    reservedQuantity: resolved.balance.reservedQuantity.toString(),
    revision: resolved.balance.revision,
    stockBehavior:
      resolved.enteredUnit.stockBehavior ===
      InventoryUnitStockBehavior.PACKAGED_STOCK
        ? ("packaged_stock" as const)
        : resolved.enteredUnit.stockBehavior ===
            InventoryUnitStockBehavior.ALTERNATE_TRANSACTION
          ? ("alternate_transaction" as const)
          : ("canonical_shared" as const),
  }
}

/**
 * Read-only availability for Progressive Catalog attestations. Unlike the
 * general inventory helper, this never creates a zero balance source merely
 * because a request or Quote inspected the Offering.
 */
export async function getConfiguredCatalogOfferingAvailability(
  db: InventoryDb,
  input: { offeringId: string; storeId: string; tenantId: string },
) {
  const resolved = await resolveOfferingInventory(db, input, {
    createBalanceSource: false,
  })
  const availableBalanceQuantity = balanceAvailable(resolved.balance)
  const availableOfferingQuantity = resolved.usesSharedPool
    ? floorExactDecimalQuotient(
        availableBalanceQuantity,
        resolved.enteredUnit.factor.toString(),
        resolved.enteredUnit.transactionScale,
      )
    : parseExactDecimal(availableBalanceQuantity, {
        maxScale: resolved.enteredUnit.transactionScale,
      })
  return {
    availableBalanceQuantity,
    onHandQuantity: resolved.balance.onHandQuantity.toString(),
    reservedQuantity: resolved.balance.reservedQuantity.toString(),
    factor: resolved.usesSharedPool
      ? resolved.enteredUnit.factor.toString()
      : "1",
    transactionScale: resolved.enteredUnit.transactionScale,
    balanceUnitName:
      resolved.configuration.units.find(
        (unit) => unit.id === resolved.balance.inventoryUnitId,
      )?.name ?? "stock units",
    availableOfferingQuantity,
    offeringUnitName: resolved.enteredUnit.name,
    offeringName: resolved.offering.name,
    variantName: resolved.offering.variant.name,
    balanceSourceId: resolved.balance.id,
    configurationVersionId: resolved.configuration.id,
    revision: resolved.balance.revision,
  }
}

export type ReserveCatalogOfferingStockInput = {
  clientReservationId: string
  commercialOrderLineId?: string
  enteredQuantity: string
  expectedBalanceRevision?: number
  expectedConfigurationVersionId: string
  expiresAt?: Date
  offeringId: string
  schemaVersion: number
  storeId: string
  tenantId: string
}

export async function reserveCatalogOfferingStockInTransaction(
  tx: Prisma.TransactionClient,
  input: ReserveCatalogOfferingStockInput,
) {
  assertSchemaVersion(input.schemaVersion)
  const hash = payloadHash(input)

  const previous = await tx.stockReservation.findUnique({
    where: {
      tenantId_clientReservationId: {
        clientReservationId: input.clientReservationId,
        tenantId: input.tenantId,
      },
    },
  })
  if (previous) {
    if (previous.payloadHash !== hash) {
      throw new CatalogError(
        "IDEMPOTENCY_MISMATCH",
        "This reservation identity was already used with different input.",
      )
    }
    return serializeReservation(previous)
  }

  const resolved = await resolveOfferingInventory(tx, input)
  if (resolved.configuration.id !== input.expectedConfigurationVersionId) {
    throw new CatalogError(
      "STALE_CONFIGURATION",
      "The Product unit configuration changed before reservation.",
    )
  }
  if (
    input.expectedBalanceRevision !== undefined &&
    resolved.balance.revision !== input.expectedBalanceRevision
  ) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "The inventory balance changed before reservation.",
    )
  }

  const enteredQuantity = parseExactDecimal(input.enteredQuantity, {
    allowZero: false,
    maxScale: resolved.enteredUnit.transactionScale,
  })
  const canonicalQuantity = multiplyExactDecimals(
    enteredQuantity,
    resolved.enteredUnit.factor.toString(),
    EXACT_CANONICAL_MAX_SCALE,
  )
  const reservedBalanceQuantity = resolved.usesSharedPool
    ? canonicalQuantity
    : enteredQuantity
  if (
    compareExactDecimals(
      balanceAvailable(resolved.balance),
      reservedBalanceQuantity,
    ) < 0
  ) {
    throw new CatalogError(
      "INSUFFICIENT_STOCK",
      "The selected Balance Source has insufficient available stock.",
    )
  }

  const nextReserved = addExactDecimals(
    resolved.balance.reservedQuantity.toString(),
    reservedBalanceQuantity,
  )
  const updated = await tx.stockBalanceSource.updateMany({
    data: {
      reservedQuantity: nextReserved,
      revision: { increment: 1 },
    },
    where: { id: resolved.balance.id, revision: resolved.balance.revision },
  })
  if (updated.count !== 1) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "The inventory balance changed while reserving stock.",
    )
  }
  // Sales and confirmed storefront orders both reserve here; available stock
  // drops now (fulfilment later moves on-hand and reserved together).
  if (resolved.usesSharedPool)
    await recordStockThresholdAlertInTransaction(tx, {
      tenantId: input.tenantId,
      storeId: input.storeId,
      balanceSourceId: resolved.balance.id,
      balanceRevision: resolved.balance.revision + 1,
      productId: resolved.balance.productId,
      availableBefore: balanceAvailable(resolved.balance),
      availableAfter: subtractExactDecimals(
        balanceAvailable(resolved.balance),
        reservedBalanceQuantity,
      ),
      origin: "system",
    })

  const reservation = await tx.stockReservation.create({
    data: {
      balanceRevisionSnapshot: resolved.balance.revision,
      balanceSourceId: resolved.balance.id,
      canonicalQuantity,
      clientReservationId: input.clientReservationId,
      commercialOrderLineId: input.commercialOrderLineId,
      configurationVersionId: resolved.configuration.id,
      enteredInventoryUnitId: resolved.enteredUnit.id,
      enteredQuantity,
      expiresAt: input.expiresAt,
      offeringId: resolved.offering.id,
      payloadHash: hash,
      schemaVersion: input.schemaVersion,
      storeId: input.storeId,
      tenantId: input.tenantId,
      unitFactorSnapshot: resolved.enteredUnit.factor,
    },
  })
  return serializeReservation(reservation)
}

export async function reserveCatalogOfferingStock(
  db: PrismaClient,
  input: ReserveCatalogOfferingStockInput,
) {
  const alerts = businessAlertPushScope(db)
  const reservation = await db.$transaction((tx) =>
    reserveCatalogOfferingStockInTransaction(alerts.track(tx), input),
  )
  await alerts.flush()
  return reservation
}

export async function releaseCatalogStockReservation(
  db: PrismaClient,
  input: { reservationId: string; tenantId: string },
) {
  return db.$transaction((tx) =>
    releaseCatalogStockReservationInTransaction(tx, input),
  )
}

/** Source commands own authorization and financial/order locks before releasing stock. */
export async function releaseCatalogStockReservationInTransaction(
  tx: Prisma.TransactionClient,
  input: { reservationId: string; tenantId: string },
  options: {
    expectedStoreId?: string
    expectedCommercialOrderLineId?: string
    requireUncommitted?: boolean
  } = {},
) {
  const reservations = await tx.$queryRaw<
    Array<{ id: string; storeId: string; balanceSourceId: string }>
  >`
    SELECT "id", "storeId", "balanceSourceId" FROM "StockReservation"
    WHERE "id" = ${input.reservationId} AND "tenantId" = ${input.tenantId}
    FOR UPDATE
  `
  const identity = reservations[0]
  if (
    reservations.length !== 1 ||
    !identity ||
    identity.id !== input.reservationId
  )
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Stock Reservation not found.",
    )
  const balances = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StockBalanceSource"
    WHERE "id" = ${identity.balanceSourceId} AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${identity.storeId} FOR UPDATE
  `
  if (balances.length !== 1 || balances[0]?.id !== identity.balanceSourceId)
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Reservation Balance Source not found.",
    )
  const reservation = await tx.stockReservation.findFirst({
    include: { balanceSource: true, enteredInventoryUnit: true },
    where: { id: input.reservationId, tenantId: input.tenantId },
  })
  if (
    !reservation ||
    reservation.storeId !== identity.storeId ||
    reservation.balanceSourceId !== identity.balanceSourceId
  ) {
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Stock Reservation not found.",
    )
  }
  if (
    (options.expectedStoreId !== undefined &&
      reservation.storeId !== options.expectedStoreId) ||
    (options.expectedCommercialOrderLineId !== undefined &&
      reservation.commercialOrderLineId !==
        options.expectedCommercialOrderLineId)
  )
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Reservation ownership changed. Reload before retrying.",
    )
  if (
    options.requireUncommitted &&
    (reservation.status === StockReservationStatus.COMMITTED ||
      reservation.committedOperationId ||
      reservation.committedAt)
  )
    throw new CatalogError(
      "INVALID_ORDER",
      "Committed stock requires a return, not reservation release.",
    )
  if (reservation.status !== StockReservationStatus.ACTIVE) {
    return serializeReservation(reservation)
  }

  const reservedBalanceQuantity =
    reservation.enteredInventoryUnit.stockBehavior ===
    InventoryUnitStockBehavior.PACKAGED_STOCK
      ? reservation.enteredQuantity.toString()
      : reservation.canonicalQuantity.toString()
  const nextReserved = subtractExactDecimals(
    reservation.balanceSource.reservedQuantity.toString(),
    reservedBalanceQuantity,
  )
  if (compareExactDecimals(nextReserved, "0") < 0)
    throw new CatalogError(
      "INVALID_STOCK_OPERATION",
      "Reserved stock does not cover this reservation.",
    )
  const updated = await tx.stockBalanceSource.updateMany({
    data: { reservedQuantity: nextReserved, revision: { increment: 1 } },
    where: {
      id: reservation.balanceSourceId,
      tenantId: input.tenantId,
      storeId: reservation.storeId,
      revision: reservation.balanceSource.revision,
    },
  })
  if (updated.count !== 1) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "The inventory balance changed while releasing stock.",
    )
  }
  const released = await tx.stockReservation.update({
    data: { releasedAt: new Date(), status: StockReservationStatus.RELEASED },
    where: { id: reservation.id },
  })
  return serializeReservation(released)
}

export type CommitCatalogStockReservationInput = {
  actorUserId: string
  clientOperationId: string
  operationType?: "reservation_commit" | "sale_fulfillment"
  reason?: string
  reservationId: string
  schemaVersion: number
  source: string
  tenantId: string
}

/** The outer source owns authorization and acquires its FinanceBook before stock. */
export async function commitCatalogStockReservationInTransaction(
  tx: Prisma.TransactionClient,
  input: CommitCatalogStockReservationInput,
  options: {
    expectedStoreId?: string
    expectedCommercialOrderLineId?: string
    financialContext?: { bookId: string } | null
    /**
     * The caller already holds a lock that serializes this identity (the
     * owning Order), so the first replay read is not repeated after the
     * reservation lock.
     */
    serializedByCaller?: boolean
    /** Caller-owned review assertion after reservation/balance locks, before effects. */
    beforeCommit?: () => Promise<void>
  } = {},
) {
  assertSchemaVersion(input.schemaVersion)
  const hash = payloadHash(input)
  const readPrevious = () =>
    tx.stockOperation.findUnique({
      include: { movements: true },
      where: {
        tenantId_clientOperationId: {
          clientOperationId: input.clientOperationId,
          tenantId: input.tenantId,
        },
      },
    })
  const replay = (
    previous: NonNullable<Awaited<ReturnType<typeof readPrevious>>>,
  ) => {
    if (previous.payloadHash !== hash)
      throw new CatalogError(
        "IDEMPOTENCY_MISMATCH",
        "This stock operation identity was already used with different input.",
      )
    return {
      id: previous.id,
      movements: previous.movements.map((movement) => ({
        balanceSourceId: movement.balanceSourceId,
        enteredQuantity: movement.enteredQuantity.toFixed(),
        resultingOnHandQuantity: movement.resultingOnHandQuantity.toFixed(),
        signedCanonicalEffect: movement.signedCanonicalEffect.toFixed(),
      })),
    }
  }
  const previous = await readPrevious()
  if (previous) return replay(previous)

  const lockedReservations = await tx.$queryRaw<
    Array<{ id: string; storeId: string; balanceSourceId: string }>
  >`
    SELECT "id", "storeId", "balanceSourceId" FROM "StockReservation"
    WHERE "id" = ${input.reservationId} AND "tenantId" = ${input.tenantId}
    FOR UPDATE
  `
  const identity = lockedReservations[0]
  if (
    lockedReservations.length !== 1 ||
    !identity ||
    identity.id !== input.reservationId
  )
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Stock Reservation not found.",
    )
  // Without a Book, the reservation lock is what serializes identical commands.
  const concurrentPrevious = options.serializedByCaller
    ? null
    : await readPrevious()
  if (concurrentPrevious) return replay(concurrentPrevious)
  if (
    options.expectedStoreId !== undefined &&
    identity.storeId !== options.expectedStoreId
  )
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Reservation Store ownership changed. Reload before retrying.",
    )

  const lockedBalances = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StockBalanceSource"
    WHERE "id" = ${identity.balanceSourceId} AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${identity.storeId}
    FOR UPDATE
  `
  if (
    lockedBalances.length !== 1 ||
    lockedBalances[0]?.id !== identity.balanceSourceId
  )
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Reservation Balance Source not found.",
    )
  const reservation = await tx.stockReservation.findFirst({
    include: { balanceSource: true, enteredInventoryUnit: true },
    where: { id: input.reservationId, tenantId: input.tenantId },
  })
  if (
    !reservation ||
    reservation.storeId !== identity.storeId ||
    reservation.balanceSourceId !== identity.balanceSourceId
  )
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Stock Reservation not found.",
    )
  const isProductFulfillment = input.operationType === "sale_fulfillment"
  if (
    isProductFulfillment
      ? reservation.commercialOrderLineId === null ||
        reservation.commercialOrderLineId !==
          options.expectedCommercialOrderLineId
      : reservation.commercialOrderLineId !== null
  )
    throw new CatalogError(
      "INVALID_STOCK_OPERATION",
      "Product reservations must be fulfilled through their owning Commercial Order.",
    )
  if (
    reservation.status !== StockReservationStatus.ACTIVE ||
    reservation.committedOperationId !== null
  )
    throw new CatalogError(
      "RESERVATION_NOT_FOUND",
      "Only an active uncommitted Stock Reservation can be committed.",
    )

  const { resultingOnHand, resultingReserved } =
    reservationCommitImpact(reservation)
  await options.beforeCommit?.()
  const effectiveAt = new Date()
  const updated = await tx.stockBalanceSource.updateMany({
    data: {
      onHandQuantity: resultingOnHand,
      reservedQuantity: resultingReserved,
      revision: { increment: 1 },
    },
    where: {
      id: reservation.balanceSourceId,
      tenantId: input.tenantId,
      storeId: identity.storeId,
      revision: reservation.balanceSource.revision,
    },
  })
  if (updated.count !== 1)
    throw new CatalogError(
      "REVISION_CONFLICT",
      "The inventory balance changed while committing stock.",
    )
  const operation = await tx.stockOperation.create({
    data: {
      actorUserId: input.actorUserId,
      clientOperationId: input.clientOperationId,
      payloadHash: hash,
      reason: input.reason?.trim() || null,
      source: input.source,
      storeId: reservation.storeId,
      tenantId: input.tenantId,
      effectiveAt,
      type: isProductFulfillment
        ? StockOperationType.SALE_FULFILLMENT
        : StockOperationType.RESERVATION_COMMIT,
    },
  })
  const movement = await tx.stockMovement.create({
    data: {
      balanceSourceId: reservation.balanceSourceId,
      configurationVersionId: reservation.configurationVersionId,
      enteredInventoryUnitId: reservation.enteredInventoryUnitId,
      enteredQuantity: reservation.enteredQuantity,
      operationId: operation.id,
      previousOnHandQuantity: reservation.balanceSource.onHandQuantity,
      resultingOnHandQuantity: resultingOnHand,
      signedCanonicalEffect: subtractExactDecimals(
        "0",
        reservation.canonicalQuantity.toFixed(),
      ),
      transactionScaleSnapshot:
        reservation.enteredInventoryUnit.transactionScale,
      unitFactorSnapshot: reservation.unitFactorSnapshot,
    },
  })
  await tx.stockReservation.update({
    data: {
      committedAt: operation.effectiveAt,
      committedOperationId: operation.id,
      status: StockReservationStatus.COMMITTED,
    },
    where: { id: reservation.id },
  })
  // ProductFulfillment owns its own issue adapter after its source is saved.
  // A missing Book at coordination time adds no finance requirements or writes.
  if (!isProductFulfillment && options.financialContext !== null) {
    await recordReservationCommitValuationInTransaction(tx, {
      tenantId: input.tenantId,
      stockOperationId: operation.id,
      expectedStockRevision: reservation.balanceSource.revision + 1,
      expectedBookId: options.financialContext?.bookId,
    })
  }
  return {
    id: operation.id,
    movements: [
      {
        balanceSourceId: movement.balanceSourceId,
        enteredQuantity: movement.enteredQuantity.toFixed(),
        resultingOnHandQuantity: movement.resultingOnHandQuantity.toFixed(),
        signedCanonicalEffect: movement.signedCanonicalEffect.toFixed(),
      },
    ],
  }
}

export async function commitCatalogStockReservation(
  db: PrismaClient,
  input: CommitCatalogStockReservationInput,
) {
  assertSchemaVersion(input.schemaVersion)
  if (input.operationType === "sale_fulfillment")
    throw new CatalogError(
      "INVALID_STOCK_OPERATION",
      "Product reservations must be fulfilled through their owning Commercial Order.",
    )
  return db.$transaction(
    async (tx) => {
      const identity = await tx.stockReservation.findFirst({
        select: { storeId: true },
        where: { id: input.reservationId, tenantId: input.tenantId },
      })
      if (!identity) {
        throw new CatalogError(
          "RESERVATION_NOT_FOUND",
          "Stock Reservation not found.",
        )
      }
      const financialContext = await lockInventoryFinancialStore(tx, {
        tenantId: input.tenantId,
        storeId: identity.storeId,
      })
      return commitCatalogStockReservationInTransaction(tx, input, {
        expectedStoreId: identity.storeId,
        financialContext,
      })
    },
    { maxWait: 10_000, timeout: 30_000 },
  )
}
