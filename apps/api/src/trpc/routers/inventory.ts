import {
  type EwaTradeRole,
  canManageSalesOperations,
  canOperatePos,
  normalizeRole,
} from "@ewatrade/auth/roles"
import { canStaffPerform } from "@ewatrade/auth/store-access"
import { StockOperationType } from "@ewatrade/db/enums"
import type { TenantContext } from "@ewatrade/db/queries"
import { FinanceError } from "@ewatrade/db/queries"
import {
  CatalogError,
  commitCatalogStockReservation,
  correctStockOperation,
  createAndDispatchStockTransfer,
  createInventoryCloseout,
  createStockCount,
  discardStockCount,
  exportInventoryAuditRows,
  finalizeInventoryCloseout,
  finalizeStockCount,
  getCatalogOfferingAvailability,
  getConfiguredCatalogOfferingAvailability,
  getInventoryBalanceSource,
  getInventoryCloseoutReview,
  getInventoryOperationTotals,
  getInventoryReconciliationSummary,
  getStockCountReview,
  getStockOperationAudit,
  getStockTransferReview,
  listCatalogLowStockPage,
  listCatalogRunningLow,
  listDraftStockCounts,
  listInventoryBalancePage,
  listInventoryBalanceReport,
  listInventoryCloseouts,
  listInventoryCompatibleTotalsPage,
  listInventoryOperationHistory,
  listInventoryOperationHistoryPage,
  listServiceAssignees,
  listStockOperationCategoryNames,
  listStockTransfers,
  listStockTransfersPage,
  moveInventoryCustody,
  postSingleBalanceStockOperation,
  readCatalogProductLowStockLevel,
  receiveOrCancelStockTransfer,
  releaseCatalogStockReservation,
  reserveCatalogOfferingStock,
  reverseStockTransformation,
  setCatalogProductLowStockLevel,
  transformPackagedStock,
} from "@ewatrade/db/queries"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"

import { z } from "zod"
import {
  inventoryAuditExportSchema,
  inventoryBalancePageSchema,
  inventoryBalanceReportSchema,
  inventoryBalanceSourceSchema,
  inventoryCategorySuggestionsSchema,
  inventoryCloseoutReviewSchema,
  inventoryCommitReservationSchema,
  inventoryCompatibleTotalsPageSchema,
  inventoryCorrectOperationSchema,
  inventoryCreateCloseoutSchema,
  inventoryCreateStockCountSchema,
  inventoryCustodyAssigneesSchema,
  inventoryDiscardStockCountSchema,
  inventoryDispatchTransferSchema,
  inventoryFinalizeCloseoutSchema,
  inventoryFinalizeStockCountSchema,
  inventoryListCloseoutsSchema,
  inventoryListTransfersSchema,
  inventoryLowStockPageSchema,
  inventoryMoveCustodySchema,
  inventoryOfferingAvailabilitySchema,
  inventoryOperationAuditSchema,
  inventoryOperationHistoryPageSchema,
  inventoryOperationHistorySchema,
  inventoryOperationTotalsSchema,
  inventoryReconciliationReportSchema,
  inventoryRecordInternalUseSchema,
  inventoryReleaseReservationSchema,
  inventoryReserveOfferingSchema,
  inventoryReverseTransformationSchema,
  inventoryRunningLowSchema,
  inventorySetLowStockLevelSchema,
  inventorySingleBalanceOperationSchema,
  inventoryStockCountReviewSchema,
  inventoryStockCountsSchema,
  inventoryTransferReviewSchema,
  inventoryTransfersPageSchema,
  inventoryTransformationSchema,
  inventoryTransitionTransferSchema,
} from "../../schemas/inventory"
import { createTRPCRouter, protectedProcedure } from "../init"
import { plainInventoryRuleMessage } from "../inventory-rule-messages"

function inventoryRole(role: string): EwaTradeRole {
  const normalized = normalizeRole(role)
  if (!normalized || !canOperatePos(normalized)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to operate inventory.",
    })
  }
  return normalized
}

export function assertCanManageInventory(tenant: TenantContext) {
  if (tenant.staffAccess?.mode === "SCOPED") return // Central procedure guard checks the requested Store and action.
  const normalized = inventoryRole(tenant.membership.role)
  if (!canManageSalesOperations(normalized)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to manage inventory.",
    })
  }
}

/**
 * Stock cost is Finance data. Finance and Shipments are owner/admin only, so
 * stock reads hide cost snapshots from managers and scoped staff.
 */
export function canSeeStockCost(tenant: TenantContext) {
  const role =
    tenant.staffAccess?.mode === "SCOPED"
      ? tenant.staffAccess.businessRole
      : tenant.membership.role
  return ["OWNER", "ADMIN"].includes(String(role).toUpperCase())
}

/** The user can change stock at this Store (scoped staff: their stock permission). */
export function canActForStore(tenant: TenantContext, storeId: string) {
  return (
    tenant.stores.some((store) => store.id === storeId) &&
    (!tenant.staffAccess ||
      canStaffPerform(tenant.staffAccess, "stock", storeId))
  )
}

/**
 * Archived items keep their stock countable (count, correct, loss, use) but
 * take no new stock: no Stock in and no new transfer.
 */
async function assertStockNotArchived(
  ctx: {
    db: Parameters<typeof listInventoryBalanceReport>[0]
    tenantContext: TenantContext
  },
  balanceSourceId: string,
  action: "receive" | "send",
) {
  const balance = await ctx.db.stockBalanceSource.findFirst({
    where: { id: balanceSourceId, tenantId: ctx.tenantContext.tenant.id },
    select: {
      product: {
        select: { catalogItem: { select: { name: true, status: true } } },
      },
      variant: { select: { status: true } },
    },
  })
  if (
    balance &&
    (balance.product.catalogItem.status === "ARCHIVED" ||
      balance.variant.status === "ARCHIVED")
  ) {
    const message = `${balance.product.catalogItem.name} is archived, so it can’t ${action === "receive" ? "take new stock" : "be sent to another store"}. You can still count or correct it.`
    // A rule the person can read: shown as is, not masked as bad input.
    throw new TRPCError({
      cause: ruleRejectedError(new Error(message)),
      code: "BAD_REQUEST",
      message,
    })
  }
}

function withoutCost<
  T extends {
    totalCostMinorSnapshot: string | null
    unitCostMinorSnapshot: number | null
  },
>(row: T): T {
  return { ...row, totalCostMinorSnapshot: null, unitCostMinorSnapshot: null }
}

function resolveStoreId(
  stores: Array<{ id: string }>,
  activeStore: { id: string } | null,
  requestedStoreId?: string,
) {
  if (requestedStoreId) {
    if (!stores.some((store) => store.id === requestedStoreId)) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Store not found for this business.",
      })
    }
    return requestedStoreId
  }
  const storeId = activeStore?.id ?? stores[0]?.id
  if (!storeId) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Create a Store before operating inventory.",
    })
  }
  return storeId
}

function stockOperationType(type?: string) {
  if (!type) return undefined
  // The "stock_count" history filter is the ledger's count reconciliation.
  if (type === "stock_count") return StockOperationType.COUNT_RECONCILIATION
  return StockOperationType[
    type.toUpperCase() as keyof typeof StockOperationType
  ]
}

function inventoryError(error: CatalogError | FinanceError) {
  if (error instanceof FinanceError) {
    return new TRPCError({
      cause: error,
      code:
        error.code === "FORBIDDEN"
          ? "FORBIDDEN"
          : error.code === "NOT_FOUND"
            ? "NOT_FOUND"
            : error.code === "CONFLICT" || error.code === "CLOSED_PERIOD"
              ? "CONFLICT"
              : "BAD_REQUEST",
      message: error.message,
    })
  }
  if (
    error.code === "CATALOG_ITEM_NOT_FOUND" ||
    error.code === "CATALOG_OFFERING_NOT_FOUND" ||
    error.code === "RESERVATION_NOT_FOUND" ||
    error.code === "STOCK_COUNT_NOT_FOUND" ||
    error.code === "STORE_NOT_FOUND"
  ) {
    return new TRPCError({
      cause: error,
      code: "NOT_FOUND",
      message: error.message,
    })
  }
  // Rules the person can fix (not enough free stock, stock with staff, packs)
  // show their reason in plain words. Nothing was committed, so the form stays
  // editable; changed-while-typing conflicts keep the refresh path below.
  const plain = plainInventoryRuleMessage(error)
  if (plain) {
    return new TRPCError({
      cause: ruleRejectedError(new Error(plain)),
      code: "BAD_REQUEST",
      message: plain,
    })
  }
  if (
    error.code === "IDEMPOTENCY_MISMATCH" ||
    error.code === "OFFERING_UNAVAILABLE" ||
    error.code === "REVISION_CONFLICT" ||
    error.code === "STALE_CONFIGURATION"
  ) {
    return new TRPCError({
      cause: error,
      code: "CONFLICT",
      message: error.message,
    })
  }
  return new TRPCError({
    cause: error,
    code: "BAD_REQUEST",
    message: error.message,
  })
}

export const inventoryRouter = createTRPCRouter({
  balanceSource: protectedProcedure
    .input(inventoryBalanceSourceSchema)
    .query(({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      return getInventoryBalanceSource(ctx.db, {
        balanceSourceId: input.balanceSourceId,
        storeId,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  custodyAssignees: protectedProcedure
    .input(inventoryCustodyAssigneesSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      const assignees = await listServiceAssignees(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
        storeId,
      })
      return {
        storeId,
        assignees: assignees.map((assignee) => {
          const name = assignee.name.trim()
          // The canonical helper falls back to email; a missing human label
          // remains unavailable on this stock picker instead of exposing it.
          return {
            id: assignee.id,
            name:
              name && name.toLowerCase() !== assignee.email.trim().toLowerCase()
                ? name
                : null,
            role: assignee.role,
          }
        }),
      }
    }),

  categorySuggestions: protectedProcedure
    .input(inventoryCategorySuggestionsSchema)
    .query(({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      return listStockOperationCategoryNames(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  transferReview: protectedProcedure
    .input(inventoryTransferReviewSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      // Without a Store the transfer may be any one whose both Stores the
      // user can act for (All stores); with one it must touch that Store.
      const storeId = input.storeId
        ? resolveStoreId(
            ctx.tenantContext.stores,
            ctx.tenantContext.activeStore,
            input.storeId,
          )
        : undefined
      try {
        return await getStockTransferReview(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          storeId,
          transferId: input.transferId,
          allowedStoreIds: ctx.tenantContext.stores
            .filter(
              (store) =>
                !ctx.tenantContext.staffAccess ||
                canStaffPerform(
                  ctx.tenantContext.staffAccess,
                  "stock",
                  store.id,
                ),
            )
            .map((store) => store.id),
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  transfers: protectedProcedure
    .input(inventoryListTransfersSchema)
    .query(({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      return listStockTransfers(ctx.db, {
        ...input,
        allowedStoreIds:
          ctx.tenantContext.staffAccess?.mode === "SCOPED"
            ? ctx.tenantContext.stores.map((store) => store.id)
            : undefined,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  transfersPage: protectedProcedure
    .input(inventoryTransfersPageSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const { direction: _direction, flow, ...filters } = input
      if (filters.storeId)
        resolveStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          filters.storeId,
        )
      try {
        return await listStockTransfersPage(ctx.db, {
          ...filters,
          direction: flow,
          allowedStoreIds:
            ctx.tenantContext.staffAccess?.mode === "SCOPED"
              ? ctx.tenantContext.stores.map((store) => store.id)
              : undefined,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  auditExport: protectedProcedure
    .input(inventoryAuditExportSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const rows = await exportInventoryAuditRows(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
      return canSeeStockCost(ctx.tenantContext) ? rows : rows.map(withoutCost)
    }),

  lowStockPage: protectedProcedure
    .input(inventoryLowStockPageSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      return listCatalogLowStockPage(ctx.db, {
        ...input,
        storeId,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  runningLow: protectedProcedure
    .input(inventoryRunningLowSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      return listCatalogRunningLow(ctx.db, {
        storeId: resolveStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          input.storeId,
        ),
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  compatibleTotalsPage: protectedProcedure
    .input(inventoryCompatibleTotalsPageSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await listInventoryCompatibleTotalsPage(ctx.db, {
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),
  balancePage: protectedProcedure
    .input(inventoryBalancePageSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await listInventoryBalancePage(ctx.db, {
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  balanceReport: protectedProcedure
    .input(inventoryBalanceReportSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      return listInventoryBalanceReport(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  operationAudit: protectedProcedure
    .input(inventoryOperationAuditSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      if (input.storeId)
        resolveStoreId(
          ctx.tenantContext.stores,
          ctx.tenantContext.activeStore,
          input.storeId,
        )
      const audit = await getStockOperationAudit(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
      return audit && !canSeeStockCost(ctx.tenantContext)
        ? { ...audit, movements: audit.movements.map(withoutCost) }
        : audit
    }),

  operationHistory: protectedProcedure
    .input(inventoryOperationHistorySchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await listInventoryOperationHistory(ctx.db, {
          ...input,
          tenantId: ctx.tenantContext.tenant.id,
          type: stockOperationType(input.type),
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  /** Complete history, filtered on the server before each page is cut. */
  operationHistoryPage: protectedProcedure
    .input(inventoryOperationHistoryPageSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        const { direction: _direction, ...filters } = input
        return await listInventoryOperationHistoryPage(ctx.db, {
          ...filters,
          tenantId: ctx.tenantContext.tenant.id,
          type: stockOperationType(input.type),
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  /** Exact net effect of the matching operations, corrections included. */
  operationTotals: protectedProcedure
    .input(inventoryOperationTotalsSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await getInventoryOperationTotals(ctx.db, {
          ...input,
          tenantId: ctx.tenantContext.tenant.id,
          type: stockOperationType(input.type),
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  reconciliationReport: protectedProcedure
    .input(inventoryReconciliationReportSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      return getInventoryReconciliationSummary(ctx.db, {
        ...input,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),
  commitReservation: protectedProcedure
    .input(inventoryCommitReservationSchema)
    .mutation(async ({ ctx, input }) => {
      inventoryRole(ctx.tenantContext.membership.role)
      try {
        return await commitCatalogStockReservation(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  correctOperation: protectedProcedure
    .input(inventoryCorrectOperationSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await correctStockOperation(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  closeouts: protectedProcedure
    .input(inventoryListCloseoutsSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      return listInventoryCloseouts(ctx.db, {
        ...input,
        storeId,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  closeoutReview: protectedProcedure
    .input(inventoryCloseoutReviewSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await getInventoryCloseoutReview(ctx.db, {
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  createCloseout: protectedProcedure
    .input(inventoryCreateCloseoutSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await createInventoryCloseout(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  stockCountReview: protectedProcedure
    .input(inventoryStockCountReviewSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await getStockCountReview(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          storeId,
          stockCountId: input.stockCountId,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  lowStockLevel: protectedProcedure
    .input(z.object({ productId: z.string().trim().min(1).max(128) }).strict())
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await readCatalogProductLowStockLevel(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          productId: input.productId,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  setLowStockLevel: protectedProcedure
    .input(inventorySetLowStockLevelSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await setCatalogProductLowStockLevel(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          productId: input.productId,
          level: input.lowStockLevel,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  stockCounts: protectedProcedure
    .input(inventoryStockCountsSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      return listDraftStockCounts(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
        storeId,
        limit: input.limit,
      })
    }),

  discardStockCount: protectedProcedure
    .input(inventoryDiscardStockCountSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await discardStockCount(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          storeId,
          stockCountId: input.stockCountId,
        })
      } catch (error) {
        if (error instanceof CatalogError) throw inventoryError(error)
        throw error
      }
    }),

  createStockCount: protectedProcedure
    .input(inventoryCreateStockCountSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await createStockCount(ctx.db, {
          actorUserId: ctx.session.user.id,
          clientOperationId: input.clientOperationId,
          lines: input.lines,
          reason: input.actorNote,
          schemaVersion: input.schemaVersion,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  dispatchTransfer: protectedProcedure
    .input(inventoryDispatchTransferSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      await assertStockNotArchived(ctx, input.sourceBalanceSourceId, "send")
      try {
        return await createAndDispatchStockTransfer(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  finalizeCloseout: protectedProcedure
    .input(inventoryFinalizeCloseoutSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await finalizeInventoryCloseout(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  finalizeStockCount: protectedProcedure
    .input(inventoryFinalizeStockCountSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await finalizeStockCount(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  configuredOfferingAvailability: protectedProcedure
    .input(inventoryOfferingAvailabilitySchema)
    .query(async ({ ctx, input }) => {
      inventoryRole(ctx.tenantContext.membership.role)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await getConfiguredCatalogOfferingAvailability(ctx.db, {
          offeringId: input.offeringId,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  offeringAvailability: protectedProcedure
    .input(inventoryOfferingAvailabilitySchema)
    .query(async ({ ctx, input }) => {
      inventoryRole(ctx.tenantContext.membership.role)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await getCatalogOfferingAvailability(ctx.db, {
          offeringId: input.offeringId,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  moveCustody: protectedProcedure
    .input(inventoryMoveCustodySchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await moveInventoryCustody(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  postBalanceOperation: protectedProcedure
    .input(inventorySingleBalanceOperationSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      if (input.type === "receipt")
        await assertStockNotArchived(ctx, input.balanceSourceId, "receive")
      try {
        return await postSingleBalanceStockOperation(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  recordInternalUse: protectedProcedure
    .input(inventoryRecordInternalUseSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await postSingleBalanceStockOperation(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          direction: "decrease",
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
          type: "internal_use",
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  releaseReservation: protectedProcedure
    .input(inventoryReleaseReservationSchema)
    .mutation(async ({ ctx, input }) => {
      inventoryRole(ctx.tenantContext.membership.role)
      try {
        return await releaseCatalogStockReservation(ctx.db, {
          ...input,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  reserveOffering: protectedProcedure
    .input(inventoryReserveOfferingSchema)
    .mutation(async ({ ctx, input }) => {
      inventoryRole(ctx.tenantContext.membership.role)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await reserveCatalogOfferingStock(ctx.db, {
          ...input,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  transformPackagedStock: protectedProcedure
    .input(inventoryTransformationSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      const storeId = resolveStoreId(
        ctx.tenantContext.stores,
        ctx.tenantContext.activeStore,
        input.storeId,
      )
      try {
        return await transformPackagedStock(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          storeId,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  reverseTransformation: protectedProcedure
    .input(inventoryReverseTransformationSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      try {
        return await reverseStockTransformation(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),

  transitionTransfer: protectedProcedure
    .input(inventoryTransitionTransferSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageInventory(ctx.tenantContext)
      // Receiving acts for the receiving Store, cancelling for the sending
      // one, whichever Store the user is looking at.
      const transfer = await ctx.db.stockTransfer.findFirst({
        where: { id: input.transferId, tenantId: ctx.tenantContext.tenant.id },
        select: { sourceStoreId: true, targetStoreId: true },
      })
      if (
        !transfer ||
        !canActForStore(
          ctx.tenantContext,
          input.transition === "receive"
            ? transfer.targetStoreId
            : transfer.sourceStoreId,
        )
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            input.transition === "receive"
              ? "You can’t receive stock for this store."
              : "You can’t cancel transfers from this store.",
        })
      try {
        return await receiveOrCancelStockTransfer(ctx.db, {
          ...input,
          actorUserId: ctx.session.user.id,
          tenantId: ctx.tenantContext.tenant.id,
        })
      } catch (error) {
        if (error instanceof CatalogError || error instanceof FinanceError)
          throw inventoryError(error)
        throw error
      }
    }),
})
