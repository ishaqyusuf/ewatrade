import assert from "node:assert/strict"
import type { Prisma } from "../../../packages/db/generated/prisma/client"

assert.equal(process.env.APP_ENV, "local")
assert.equal(process.env.DEV_PROFILE, "local")
assert.equal(process.env.DATABASE_PROFILE_VERIFIED, "1")
assert.ok(
  new URL(
    process.env.EWATRADE_DATABASE_URL ?? "https://invalid",
  ).hostname.endsWith(".neon.tech"),
  "Use the existing verified local QA profile",
)

const args = process.argv.slice(2)
assert.ok(args.length === 0 || args.join(" ") === "--apply")
const apply = args.includes("--apply")
const { prisma } = await import("../../../packages/db/src/client")
const { createOwnerBusiness } = await import(
  "../../../packages/db/src/queries/owner-businesses"
)
const { createSimpleCatalogItemInTransaction } = await import(
  "../../../packages/db/src/queries/catalog"
)
const { createCustomerInTransaction } = await import(
  "../../../packages/db/src/queries/customers"
)
const { createCommercialOrderInTransaction } = await import(
  "../../../packages/db/src/queries/commercial-orders"
)
const { getCommercialOrderListTotals } = await import(
  "../../../packages/db/src/queries/commercial-order-list-totals"
)
const { getCommercialPaymentTotals } = await import(
  "../../../packages/db/src/queries/commercial-payment-totals"
)
const {
  createAndConfirmServiceIntakeInTransaction,
  transitionServiceJobLineInTransaction,
} = await import("../../../packages/db/src/queries/service-work")

const demo = {
  domain: "ishaq.qa.test",
  email: "kora-paper-print-listing@ishaq.qa.test",
  name: "Kora Paper & Print",
  slug: "kora-paper-print-listing-qa",
  currencyCode: "NGN",
  counterOrder: "listing-kora-counter-v1",
  partPaidOrder: "listing-kora-part-paid-v1",
  intake: "listing-kora-binding-v1",
} as const

type Transaction = Prisma.TransactionClient
class RehearsalComplete extends Error {}

async function readDemo(tx: Transaction, tenantId: string, storeId: string) {
  const scope = { tenantId, storeId }
  const [orders, report, payments, stock, job] = await Promise.all([
    tx.commercialOrder.findMany({
      where: scope,
      orderBy: { orderNumber: "asc" },
      select: {
        orderNumber: true,
        clientOrderId: true,
        totalMinor: true,
        amountPaidMinor: true,
        paymentStatus: true,
        payments: { select: { amountMinor: true, method: true } },
      },
    }),
    getCommercialOrderListTotals(tx, scope),
    getCommercialPaymentTotals(tx, scope),
    tx.stockBalanceSource.findFirstOrThrow({
      where: { ...scope, product: { catalogItem: { name: "A5 Notebook" } } },
      select: {
        onHandQuantity: true,
        reservedQuantity: true,
        movements: {
          select: { signedCanonicalEffect: true },
          orderBy: { createdAt: "desc" },
          take: 2,
        },
      },
    }),
    tx.serviceJob.findFirstOrThrow({
      where: { ...scope, intake: { clientIntakeId: demo.intake } },
      select: {
        commercialOrder: {
          select: { orderNumber: true },
        },
        dueCommitments: {
          where: { supersededAt: null },
          select: { promisedAt: true },
        },
        lines: { select: { status: true } },
      },
    }),
  ])
  assert.equal(orders.length, 3)
  const counter = orders.find(
    (order) => order.clientOrderId === demo.counterOrder,
  )
  const partPaid = orders.find(
    (order) => order.clientOrderId === demo.partPaidOrder,
  )
  assert.equal(counter?.totalMinor, 695000)
  assert.equal(counter.amountPaidMinor, 695000)
  assert.equal(partPaid?.totalMinor, 1220000)
  assert.equal(partPaid.amountPaidMinor, 500000)
  assert.equal(partPaid.paymentStatus, "PARTIALLY_PAID")
  assert.equal(stock.onHandQuantity.toString(), "24")
  assert.equal(stock.reservedQuantity.toString(), "0")
  assert.ok(
    stock.movements.some((movement) => movement.signedCanonicalEffect.eq(-2)),
  )
  assert.deepEqual(
    job.lines.map((line) => line.status),
    ["READY_FOR_HANDOFF"],
  )
  const [due] = job.dueCommitments
  assert.equal(job.dueCommitments.length, 1)
  assert.ok(due)
  assert.equal(due.promisedAt.getUTCHours(), 15)

  const totals = report.groups.reduce(
    (sum, group) => ({
      salesMinor: sum.salesMinor + group.orderValueMinor,
      receivedMinor: sum.receivedMinor + group.paidMinor,
      outstandingMinor: sum.outstandingMinor + group.outstandingMinor,
    }),
    { salesMinor: 0, receivedMinor: 0, outstandingMinor: 0 },
  )
  assert.deepEqual(totals, {
    salesMinor: 2365000,
    receivedMinor: 1645000,
    outstandingMinor: 720000,
  })
  assert.equal(payments.totalCount, 3)
  const [received] = payments.currencyTotals
  assert.equal(payments.currencyTotals.length, 1)
  assert.ok(received)
  assert.equal(received.currencyCode, demo.currencyCode)
  assert.equal(received.totalAmountMinor, totals.receivedMinor)
  return {
    business: demo.name,
    slug: demo.slug,
    currency: demo.currencyCode,
    ...scope,
    orders: orders.map(({ clientOrderId: _clientOrderId, ...order }) => order),
    stock: {
      item: "A5 Notebook",
      onHand: 24,
      reserved: 0,
      sold: 2,
      unit: "Piece",
    },
    job,
    totals: { orderCount: report.orderCount, ...totals },
  }
}

async function prepareDemo(tx: Transaction) {
  const existing = await tx.tenant.findUnique({
    where: { slug: demo.slug },
    select: {
      id: true,
      isActive: true,
      qaPurgeStartedAt: true,
      dataClassification: true,
      qaSourceDomain: true,
      stores: { where: { status: "ACTIVE" }, select: { id: true }, take: 2 },
      users: {
        where: { role: "OWNER", status: "ACTIVE", user: { email: demo.email } },
        select: { userId: true },
      },
    },
  })
  if (existing) {
    assert.equal(existing.dataClassification, "QA")
    assert.equal(existing.qaSourceDomain, demo.domain)
    assert.ok(existing.isActive && !existing.qaPurgeStartedAt)
    assert.equal(existing.stores.length, 1)
    assert.equal(existing.users.length, 1)
    const [store] = existing.stores
    assert.ok(store)
    return {
      state: "existing",
      ...(await readDemo(tx, existing.id, store.id)),
    }
  }

  assert.equal(await tx.user.count({ where: { email: demo.email } }), 0)
  // Provision only this synthetic local actor, as other local QA fixtures do.
  const owner = await tx.user.create({
    data: {
      ageBand: "ADULT",
      email: demo.email,
      emailVerified: true,
      name: "Kora Demo Owner",
    },
    select: { id: true },
  })
  const business = await createOwnerBusiness(tx, {
    userId: owner.id,
    businessName: demo.name,
    requestedSlug: demo.slug,
    currencyCode: demo.currencyCode,
    countryCode: "NG",
    city: "Lagos",
    region: "Lagos",
    operatingModel: "products_and_services",
    orderChannels: ["walk_in"],
    setupStatus: "complete",
  })
  assert.equal(business.slug, demo.slug)
  assert.ok(business.storeId)
  const classification = await tx.tenant.findUniqueOrThrow({
    where: { id: business.id },
    select: { dataClassification: true, qaSourceDomain: true },
  })
  assert.equal(classification.dataClassification, "QA")
  assert.equal(classification.qaSourceDomain, demo.domain)

  const scope = {
    actorUserId: owner.id,
    tenantId: business.id,
    storeId: business.storeId,
  }
  const products = [
    {
      key: "notebook",
      name: "A5 Notebook",
      priceMinor: 250000,
      openingStockQuantity: "26",
    },
    {
      key: "bag",
      name: "Kraft Gift Bag",
      priceMinor: 65000,
      openingStockQuantity: "40",
    },
    {
      key: "planner",
      name: "Desk Planner",
      priceMinor: 480000,
      openingStockQuantity: "18",
    },
  ] as const
  const offerings = new Map<
    string,
    { offeringId: string; expectedConfigurationVersionId: string }
  >()
  for (const { key, ...product } of products) {
    const item = await createSimpleCatalogItemInTransaction(tx, {
      ...scope,
      ...product,
      kind: "product",
      canonicalUnitName: "Piece",
      clientOperationId: `listing-kora-item-${key}`,
    })
    const offering = item.variants[0]?.offerings[0]
    const configuration = item.product?.currentUnitConfiguration
    assert.ok(offering && configuration)
    offerings.set(key, {
      offeringId: offering.id,
      expectedConfigurationVersionId: configuration.id,
    })
  }
  const line = (key: string, quantity: string) => {
    const offering = offerings.get(key)
    assert.ok(offering)
    return { ...offering, quantity }
  }
  const binding = await createSimpleCatalogItemInTransaction(tx, {
    ...scope,
    kind: "service",
    name: "Spiral Binding",
    priceMinor: 450000,
    workPolicy: "tracked",
    authorizationPolicy: "on_order_confirmation",
    clientOperationId: "listing-kora-item-binding",
  })
  const bindingOffering = binding.variants[0]?.offerings[0]
  assert.ok(bindingOffering)
  console.info("Prepared the fictional workspace and four catalog entries.")
  const tomi = await createCustomerInTransaction(tx, {
    tenantId: scope.tenantId,
    name: "Tomi Adeyemi",
  })
  const mira = await createCustomerInTransaction(tx, {
    tenantId: scope.tenantId,
    name: "Mira Nwosu",
  })
  await createCommercialOrderInTransaction(tx, {
    ...scope,
    clientOrderId: demo.counterOrder,
    schemaVersion: 1,
    lines: [line("notebook", "2"), line("bag", "3")],
    fulfillNow: true,
    initialPayment: {
      method: "cash",
      amountMinor: 695000,
      clientPaymentId: "listing-kora-cash-counter-v1",
    },
  })
  await createCommercialOrderInTransaction(tx, {
    ...scope,
    clientOrderId: demo.partPaidOrder,
    customerId: tomi.id,
    schemaVersion: 1,
    lines: [line("planner", "2"), line("bag", "4")],
    initialPayment: {
      method: "cash",
      amountMinor: 500000,
      clientPaymentId: "listing-kora-cash-deposit-v1",
    },
  })
  console.info("Prepared the two retail orders and their cash records.")
  // Lagos is UTC+1 year-round. Set tomorrow's pickup at 4:00 pm.
  const lagosNow = new Date(Date.now() + 60 * 60 * 1000)
  const tomorrowAfternoon = new Date(
    Date.UTC(
      lagosNow.getUTCFullYear(),
      lagosNow.getUTCMonth(),
      lagosNow.getUTCDate() + 1,
      15,
    ),
  )
  await createAndConfirmServiceIntakeInTransaction(tx, {
    ...scope,
    clientIntakeId: demo.intake,
    customerId: mira.id,
    dueCommitmentAt: tomorrowAfternoon,
    schemaVersion: 1,
    lines: [{ offeringId: bindingOffering.id, quantity: "1" }],
    initialPaymentMethod: "cash",
    initialPaymentMinor: 450000,
    instructions: "Bind one A4 portfolio with a clear front cover.",
  })
  const job = await tx.serviceJob.findFirstOrThrow({
    where: {
      tenantId: scope.tenantId,
      intake: { clientIntakeId: demo.intake },
    },
    select: { lines: { select: { id: true, revision: true } } },
  })
  assert.equal(job.lines.length, 1)
  const [jobLine] = job.lines
  assert.ok(jobLine)
  for (const [index, toStatus] of (
    ["in_progress", "ready_for_handoff"] as const
  ).entries()) {
    await transitionServiceJobLineInTransaction(tx, {
      ...scope,
      clientCommandId: `listing-kora-binding-step-${index + 1}`,
      expectedRevision: jobLine.revision + index,
      lineId: jobLine.id,
      schemaVersion: 1,
      source: "staff",
      toStatus,
    })
  }
  console.info("Prepared the paid binding job. Checking stock and totals.")
  return {
    state: apply ? "created" : "rehearsed and rolled back",
    ...(await readDemo(tx, scope.tenantId, scope.storeId)),
  }
}

try {
  let receipt: Awaited<ReturnType<typeof prepareDemo>> | undefined
  try {
    await prisma.$transaction(
      async (tx) => {
        receipt = await prepareDemo(tx)
        if (!apply) throw new RehearsalComplete()
      },
      // Keep the complete QA fixture atomic across the remote Development DB.
      { timeout: 240_000 },
    )
  } catch (error) {
    if (!(error instanceof RehearsalComplete)) throw error
  }
  console.log(JSON.stringify(receipt, null, 2))
} finally {
  await prisma.$disconnect()
}
