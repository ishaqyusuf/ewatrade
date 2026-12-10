import { timingSafeEqual } from "node:crypto"
import { prisma } from "@ewatrade/db/client"
import { z } from "zod"

const querySchema = z
  .object({
    since: z.iso.datetime().optional(),
    afterAt: z.iso.datetime().optional(),
    afterId: z
      .string()
      .regex(/^[a-z0-9]{1,100}$/i)
      .optional(),
    orderId: z
      .string()
      .regex(/^[a-z0-9]{1,100}$/i)
      .optional(),
  })
  .refine((input) => Boolean(input.afterAt) === Boolean(input.afterId))

const headers = { "Cache-Control": "private, no-store" }
const pageSize = 50

function authorized(request: Request) {
  const expected = process.env.DOMAIN_OPERATIONS_READ_KEY?.trim() ?? ""
  const received = Buffer.from(request.headers.get("authorization") ?? "")
  const bearer = Buffer.from(`Bearer ${expected}`)
  return (
    expected.length >= 32 &&
    received.length === bearer.length &&
    timingSafeEqual(received, bearer)
  )
}

/** Paid, live-tenant orders only. No contact details or provider payloads. */
export async function readDomainOrders(request: Request) {
  if (!authorized(request))
    return Response.json({ error: "Unauthorized" }, { status: 401, headers })
  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  )
  if (!parsed.success)
    return Response.json({ error: "Invalid cursor" }, { status: 400, headers })
  const { afterAt, afterId, orderId, since } = parsed.data
  const at = afterAt ? new Date(afterAt) : undefined
  const direction = since ? "asc" : "desc"
  const bound = direction === "asc" ? "gt" : "lt"
  const rows = await prisma.domainOrder.findMany({
    where: {
      tenant: { dataClassification: "LIVE" },
      paymentStatus: { in: ["PAID", "REFUND_PENDING", "REFUNDED"] },
      registrationStatus: {
        in: ["PENDING", "REGISTERING", "REGISTERED", "UNCERTAIN", "FAILED"],
      },
      paidAt: { not: null },
      ...(orderId ? { id: orderId } : {}),
      ...(since ? { updatedAt: { gte: new Date(since) } } : {}),
      ...(at && afterId
        ? {
            OR: [
              { updatedAt: { [bound]: at } },
              { updatedAt: at, id: { [bound]: afterId } },
            ],
          }
        : {}),
    },
    orderBy: [{ updatedAt: direction }, { id: direction }],
    take: pageSize + 1,
    select: {
      id: true,
      normalizedDomain: true,
      amountMinor: true,
      currencyCode: true,
      paidAt: true,
      updatedAt: true,
      tenant: { select: { name: true } },
      paymentStatus: true,
      registrationStatus: true,
      managedDomain: {
        select: {
          connections: {
            take: 1,
            orderBy: { updatedAt: "desc" },
            select: { status: true },
          },
        },
      },
    },
  })
  const page = rows.slice(0, pageSize)
  const last = page.at(-1)
  return Response.json(
    {
      orders: page.flatMap((row) =>
        row.paidAt
          ? [
              {
                id: row.id,
                business: row.tenant.name,
                domain: row.normalizedDomain,
                amountMinor: row.amountMinor,
                currency: row.currencyCode,
                paidAt: row.paidAt.toISOString(),
                updatedAt: row.updatedAt.toISOString(),
                status: orderStatus(
                  row.paymentStatus,
                  row.registrationStatus,
                  row.managedDomain?.connections[0]?.status,
                ),
              },
            ]
          : [],
      ),
      next:
        rows.length > pageSize && last
          ? { at: last.updatedAt.toISOString(), id: last.id }
          : null,
    },
    { headers },
  )
}

function orderStatus(
  payment: string,
  registration: string,
  connection?: string,
) {
  if (payment === "REFUNDED") return "refunded"
  if (
    payment === "REFUND_PENDING" ||
    registration === "FAILED" ||
    registration === "UNCERTAIN" ||
    connection === "FAILED" ||
    connection === "DISCONNECTED"
  )
    return "needs_attention"
  if (connection === "ACTIVE") return "live"
  if (registration === "REGISTERED") return "connecting"
  if (registration === "REGISTERING") return "registering"
  return "paid"
}
