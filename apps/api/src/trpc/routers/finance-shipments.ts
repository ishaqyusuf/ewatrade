import {
  CatalogError,
  FinanceError,
  adjustFinanceShipmentLineCost,
  closeFinanceShipment,
  confirmFinanceShipment,
  createFinanceShipment,
  getFinanceShipment,
  listFinanceShipments,
  mapFinanceShipmentLine,
  receiveFinanceShipment,
  reopenFinanceShipment,
  updateFinanceShipmentDraft,
} from "@ewatrade/db/queries"
import { ruleRejectedError } from "@ewatrade/errors"
import { TRPCError } from "@trpc/server"
import {
  financeShipmentAdjustSchema,
  financeShipmentCloseSchema,
  financeShipmentCreateSchema,
  financeShipmentDetailSchema,
  financeShipmentMapLineSchema,
  financeShipmentReceiveSchema,
  financeShipmentRevisionSchema,
  financeShipmentUpdateSchema,
  financeShipmentsSchema,
} from "../../schemas/finance-shipments"
import { financeProcedure } from "../finance-procedure"
import { createTRPCRouter } from "../init"

const CATALOG_CONFLICTS = [
  "REVISION_CONFLICT",
  "STALE_CONFIGURATION",
  "IDEMPOTENCY_MISMATCH",
  "INSUFFICIENT_STOCK",
]

/**
 * Shipment refusals (freight shares that don't add up, a stale revision, stock
 * that changed) are rules the person can act on. Without the rule wrapper the
 * public error hides them as "Something went wrong", so pass their words on.
 * Not-found and permission errors keep the shared finance mapping.
 */
const shipmentProcedure = financeProcedure.use(async ({ next }) => {
  const result = await next()
  if (result.ok) return result
  const cause = result.error.cause
  const code =
    cause instanceof FinanceError
      ? cause.code === "CONFLICT" || cause.code === "CLOSED_PERIOD"
        ? "CONFLICT"
        : cause.code === "FORBIDDEN" || cause.code === "NOT_FOUND"
          ? null
          : "BAD_REQUEST"
      : cause instanceof CatalogError && cause.code !== "STORE_NOT_FOUND"
        ? CATALOG_CONFLICTS.includes(cause.code)
          ? "CONFLICT"
          : "BAD_REQUEST"
        : null
  if (!code || !(cause instanceof Error)) return result
  throw new TRPCError({
    code,
    message: cause.message,
    cause: ruleRejectedError(cause, "finance.shipments"),
  })
})

/** Incoming shipments; receipts reuse the canonical received purchase owner. */
export const financeShipmentsRouter = createTRPCRouter({
  create: shipmentProcedure
    .input(financeShipmentCreateSchema)
    .mutation(({ ctx, input }) =>
      createFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  update: shipmentProcedure
    .input(financeShipmentUpdateSchema)
    .mutation(({ ctx, input }) =>
      updateFinanceShipmentDraft(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  confirm: shipmentProcedure
    .input(financeShipmentRevisionSchema)
    .mutation(({ ctx, input }) =>
      confirmFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  reopen: shipmentProcedure
    .input(financeShipmentRevisionSchema)
    .mutation(({ ctx, input }) =>
      reopenFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  mapLine: shipmentProcedure
    .input(financeShipmentMapLineSchema)
    .mutation(({ ctx, input }) =>
      mapFinanceShipmentLine(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  adjustLineCost: shipmentProcedure
    .input(financeShipmentAdjustSchema)
    .mutation(({ ctx, input }) =>
      adjustFinanceShipmentLineCost(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  receive: shipmentProcedure
    .input(financeShipmentReceiveSchema)
    .mutation(({ ctx, input }) =>
      receiveFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  close: shipmentProcedure
    .input(financeShipmentCloseSchema)
    .mutation(({ ctx, input }) =>
      closeFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  detail: shipmentProcedure
    .input(financeShipmentDetailSchema)
    .query(({ ctx, input }) =>
      getFinanceShipment(ctx.db, { ...input, ...ctx.financeActor }),
    ),
  list: shipmentProcedure
    .input(financeShipmentsSchema)
    .query(({ ctx, input }) =>
      listFinanceShipments(ctx.db, { ...input, ...ctx.financeActor }),
    ),
})
