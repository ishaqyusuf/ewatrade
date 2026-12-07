import {
  applyShoppingLineCommand,
  cancelShoppingTrip,
  createShoppingMall,
  createShoppingPhotoIntent,
  createShoppingProduct,
  exportShoppingPricesCsv,
  exportShoppingProductsCsv,
  finishShoppingTrip,
  getShoppingTripDetail,
  listRecentShoppingProductsAtMall,
  listShoppingMallCatalog,
  listShoppingMalls,
  listShoppingPriceHistory,
  listShoppingTrips,
  lookupShoppingBarcode,
  openShoppingTrip,
  presentShoppingPrice,
  reconcileShoppingTrip,
  recordShoppingPrice,
  reopenShoppingTrip,
  requireShoppingMall,
  requireShoppingProduct,
  updateShoppingProduct,
} from "@ewatrade/db/shopping"
import { z } from "zod"
import { mapShopping } from "../../shopping/errors"
import {
  shoppingOwnerProcedure,
  shoppingProcedure,
  tripViewer,
} from "../../shopping/procedures"
import { createTRPCRouter } from "../init"

const id = z.string().min(1).max(64)
/** Client-generated ids (UUIDs or similar) make offline replay safe. */
const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const minor = z.number().int().min(0).max(1_000_000_000_000)
const quantity = z.number().int().min(1).max(10_000)
const barcode = z.string().trim().min(1).max(128)
const productName = z.string().trim().min(1).max(160)
const limit = z.number().int().min(1).max(200)
const tripStatus = z.enum([
  "OPEN",
  "AWAITING_RECEIPT",
  "RECONCILED",
  "CANCELLED",
])

export const shoppingMallsRouter = createTRPCRouter({
  /** Recent first (last visited); `query` searches by name. */
  list: shoppingProcedure
    .input(
      z
        .object({ query: z.string().trim().max(80).optional(), limit })
        .partial()
        .strict()
        .optional(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShoppingMalls(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          query: input?.query,
          limit: input?.limit,
        }),
      ),
    ),
  /** Same name (case/space-insensitive) returns the existing mall: `created: false`. */
  create: shoppingProcedure
    .input(
      z
        .object({
          name: z.string().trim().min(1).max(120),
          locationText: z.string().trim().max(200).optional(),
          latitude: z.number().min(-90).max(90).optional(),
          longitude: z.number().min(-180).max(180).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        createShoppingMall(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          actorUserId: ctx.shopping.userId,
          ...input,
        }),
      ),
    ),
})

const newProduct = z
  .object({
    clientProductId: clientId,
    barcode: barcode.nullish(),
    name: productName.nullish(),
    photoId: id.nullish(),
  })
  .strict()

const lineCommand = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("add"),
      commandId: clientId,
      clientLineId: clientId,
      quantity,
      productId: id.optional(),
      newProduct: newProduct.optional(),
      shelfPriceMinor: minor.nullish(),
    })
    .strict()
    .refine((value) => Boolean(value.productId) !== Boolean(value.newProduct), {
      message: "Send either productId or newProduct.",
    }),
  z
    .object({
      kind: z.literal("increment"),
      commandId: clientId,
      clientLineId: clientId,
      by: z.number().int().min(-10_000).max(10_000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("setQuantity"),
      commandId: clientId,
      clientLineId: clientId,
      quantity,
    })
    .strict(),
  z
    .object({
      kind: z.literal("setPrice"),
      commandId: clientId,
      clientLineId: clientId,
      shelfPriceMinor: minor.nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("remove"),
      commandId: clientId,
      clientLineId: clientId,
    })
    .strict(),
  z
    .object({
      kind: z.literal("restore"),
      commandId: clientId,
      clientLineId: clientId,
    })
    .strict(),
])

const tripRef = z.object({ tripId: id }).strict()

export const shoppingTripsRouter = createTRPCRouter({
  /** Runners see their own trips; owners and admins see all (filter by shopper). */
  list: shoppingProcedure
    .input(
      z
        .object({
          status: tripStatus.optional(),
          mallId: id.optional(),
          shopperUserId: id.optional(),
          cursor: id.optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .strict()
        .optional(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShoppingTrips(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          viewer: tripViewer(ctx.shopping),
          ...input,
        }),
      ),
    ),
  detail: shoppingProcedure.input(tripRef).query(({ ctx, input }) =>
    mapShopping(() =>
      getShoppingTripDetail(ctx.db, {
        tenantId: ctx.shopping.tenantId,
        tripId: input.tripId,
        viewer: tripViewer(ctx.shopping),
      }),
    ),
  ),
  /** Resumes this shopper's OPEN trip at the mall (`resumed: true`) or opens one. */
  open: shoppingProcedure
    .input(z.object({ mallId: id, clientTripId: clientId.optional() }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        openShoppingTrip(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          mallId: input.mallId,
          shopperUserId: ctx.shopping.userId,
          currencyCode: ctx.tenantContext.tenant.currencyCode,
          clientTripId: input.clientTripId,
        }),
      ),
    ),
  /** One cart command, applied once per `commandId` (replays return `replayed: true`). */
  command: shoppingProcedure
    .input(z.object({ tripId: id, command: lineCommand }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        applyShoppingLineCommand(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          tripId: input.tripId,
          viewer: tripViewer(ctx.shopping),
          command: input.command,
        }),
      ),
    ),
  finish: shoppingProcedure.input(tripRef).mutation(({ ctx, input }) =>
    mapShopping(() =>
      finishShoppingTrip(ctx.db, {
        tenantId: ctx.shopping.tenantId,
        tripId: input.tripId,
        viewer: tripViewer(ctx.shopping),
      }),
    ),
  ),
  cancel: shoppingProcedure.input(tripRef).mutation(({ ctx, input }) =>
    mapShopping(() =>
      cancelShoppingTrip(ctx.db, {
        tenantId: ctx.shopping.tenantId,
        tripId: input.tripId,
        viewer: tripViewer(ctx.shopping),
      }),
    ),
  ),
  /** Receipt entry: receipt prices become current, the difference is stored. */
  reconcile: shoppingProcedure
    .input(
      z
        .object({
          tripId: id,
          commandId: clientId,
          receiptTotalMinor: minor,
          receiptPhotoId: id.nullish(),
          lines: z
            .array(
              z
                .object({
                  lineId: id,
                  quantity: quantity.optional(),
                  unitPriceMinor: minor.optional(),
                  lineTotalMinor: minor.optional(),
                })
                .strict()
                .refine(
                  (line) =>
                    line.unitPriceMinor === undefined ||
                    line.lineTotalMinor === undefined,
                  { message: "Send a unit price or a line total, not both." },
                ),
            )
            .max(500),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        reconcileShoppingTrip(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          viewer: tripViewer(ctx.shopping),
          ...input,
        }),
      ),
    ),
  /** Owner/admin: back to AWAITING_RECEIPT; the previous totals stay in history. */
  reopen: shoppingOwnerProcedure
    .input(
      z
        .object({ tripId: id, reason: z.string().trim().max(500).optional() })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        reopenShoppingTrip(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          tripId: input.tripId,
          viewer: tripViewer(ctx.shopping),
          reason: input.reason,
        }),
      ),
    ),
})

export const shoppingProductsRouter = createTRPCRouter({
  /** Barcode within this business, with the latest price at the mall (and its age). */
  lookup: shoppingProcedure
    .input(z.object({ barcode, mallId: id }).strict())
    .query(({ ctx, input }) =>
      mapShopping(() =>
        lookupShoppingBarcode(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          barcode: input.barcode,
          mallId: input.mallId,
        }),
      ),
    ),
  /** Offline price book for one mall, paged. */
  catalog: shoppingProcedure
    .input(
      z
        .object({
          mallId: id,
          cursor: id.optional(),
          limit: z.number().int().min(1).max(500).optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShoppingMallCatalog(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          ...input,
        }),
      ),
    ),
  /** Recently bought at the mall; `withoutBarcodeOnly` lists loose items to pick from. */
  recent: shoppingProcedure
    .input(
      z
        .object({
          mallId: id,
          withoutBarcodeOnly: z.boolean().optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listRecentShoppingProductsAtMall(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          ...input,
        }),
      ),
    ),
  /**
   * Duplicate guard: a barcode or client product id seen before returns that
   * product (`created: false`). Barcode optional (loose items need a name or photo).
   */
  create: shoppingProcedure.input(newProduct).mutation(({ ctx, input }) =>
    mapShopping(() =>
      createShoppingProduct(ctx.db, {
        tenantId: ctx.shopping.tenantId,
        actorUserId: ctx.shopping.userId,
        ...input,
      }),
    ),
  ),
  update: shoppingProcedure
    .input(
      z
        .object({
          productId: id,
          name: productName.nullish(),
          photoId: id.nullish(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(() =>
        updateShoppingProduct(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          ...input,
        }),
      ),
    ),
  priceHistory: shoppingProcedure
    .input(
      z
        .object({
          productId: id,
          mallId: id.optional(),
          limit: limit.optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) =>
      mapShopping(() =>
        listShoppingPriceHistory(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          ...input,
        }),
      ),
    ),
})

export const shoppingPricesRouter = createTRPCRouter({
  /** Shelf price seen outside a cart line (in a cart, use trips.command setPrice). */
  record: shoppingProcedure
    .input(z.object({ mallId: id, productId: id, priceMinor: minor }).strict())
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        await requireShoppingMall(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          mallId: input.mallId,
        })
        await requireShoppingProduct(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          productId: input.productId,
        })
        const price = await recordShoppingPrice(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          mallId: input.mallId,
          productId: input.productId,
          priceMinor: input.priceMinor,
          currencyCode: ctx.tenantContext.tenant.currencyCode,
          source: "SHELF",
          actorUserId: ctx.shopping.userId,
        })
        return presentShoppingPrice(price)
      }),
    ),
})

export const shoppingPhotosRouter = createTRPCRouter({
  /**
   * Declares a photo (type, size, SHA-256 hex). Then PUT the bytes to
   * `/api/shopping/photos/:photoId/upload`; read with `/content`
   * (`?variant=thumbnail` for ≈320 px). Same `clientPhotoId` returns the same intent.
   */
  createIntent: shoppingProcedure
    .input(
      z
        .object({
          kind: z.enum(["PRODUCT", "RECEIPT"]),
          contentType: z.string().min(1).max(40),
          sizeBytes: z.number().int().min(1),
          contentDigest: z.string().regex(/^[a-f0-9]{64}$/),
          clientPhotoId: clientId.optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      mapShopping(async () => {
        const photo = await createShoppingPhotoIntent(ctx.db, {
          tenantId: ctx.shopping.tenantId,
          actorUserId: ctx.shopping.userId,
          ...input,
        })
        return {
          photoId: photo.id,
          kind: photo.kind,
          status: photo.uploadStatus,
          uploadPath: `/api/shopping/photos/${photo.id}/upload`,
          contentPath: `/api/shopping/photos/${photo.id}/content`,
        }
      }),
    ),
})

function csvFile(name: string, csv: string, now = new Date()) {
  return {
    filename: `shopping-${name}-${now.toISOString().slice(0, 10)}.csv`,
    contentType: "text/csv; charset=utf-8" as const,
    csv,
  }
}

/** Owner/admin backups of what the runners have learned. */
export const shoppingExportRouter = createTRPCRouter({
  products: shoppingOwnerProcedure.query(({ ctx }) =>
    mapShopping(async () =>
      csvFile(
        "products",
        await exportShoppingProductsCsv(ctx.db, {
          tenantId: ctx.shopping.tenantId,
        }),
      ),
    ),
  ),
  prices: shoppingOwnerProcedure
    .input(z.object({ mallId: id.optional() }).strict().optional())
    .query(({ ctx, input }) =>
      mapShopping(async () => {
        if (input?.mallId)
          await requireShoppingMall(ctx.db, {
            tenantId: ctx.shopping.tenantId,
            mallId: input.mallId,
          })
        return csvFile(
          "prices",
          await exportShoppingPricesCsv(ctx.db, {
            tenantId: ctx.shopping.tenantId,
            mallId: input?.mallId,
          }),
        )
      }),
    ),
})
