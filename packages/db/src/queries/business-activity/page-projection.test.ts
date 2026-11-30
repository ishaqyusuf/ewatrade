import { afterAll, beforeEach, expect, test } from "bun:test"
import { PGlite } from "@electric-sql/pglite"
import {
  type BusinessActivityListInput,
  implementedBusinessEventHandlers,
} from "@ewatrade/notifications/business-events"
import { z } from "zod"
import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import {
  type PerformanceTrace,
  formatPerformanceServerTiming,
  withPerformanceTrace,
} from "../../performance-tracing"
import {
  getBusinessActivityFilters,
  getBusinessActivityFiltersInTransaction,
} from "./filters"
import {
  getBusinessActivityInTransaction,
  listBusinessActivity,
  listBusinessActivityInTransaction,
} from "./read"

// Synthetic PostgreSQL only. Execute the production predicates, legacy union,
// scope lock, paging and presenter without connecting to an application profile.
const memory = await PGlite.create()
afterAll(() => memory.close())
await memory.exec(`
 CREATE TABLE "User" (id text PRIMARY KEY,name text,"displayName" text);
 CREATE TABLE "Tenant" (id text PRIMARY KEY,"isActive" boolean,timezone text,metadata jsonb);
 CREATE TABLE "Membership" (id text PRIMARY KEY,"tenantId" text,"userId" text,role text,status text,"staffAccessMode" text,"staffAccessRevision" integer);
 CREATE UNIQUE INDEX ON "Membership" ("tenantId","userId");
 CREATE TABLE "Store" (id text PRIMARY KEY,"tenantId" text,name text,status text,"salesRepOrderVisibility" text);
 CREATE TABLE "StaffStoreAssignment" (id text PRIMARY KEY,"tenantId" text,"membershipId" text,"storeId" text,role text,status text);
 CREATE TABLE "SubscriptionPlan" (id text PRIMARY KEY,key text);
 CREATE TABLE "TenantSubscription" (id text PRIMARY KEY,"tenantId" text,"planId" text,provider text,status text,"billingSubscriptionId" text,"currentPeriodEndsAt" timestamp(3));
 CREATE TABLE "CommercialOrder" (id text PRIMARY KEY,"tenantId" text,"storeId" text,"createdByUserId" text,"createdAt" timestamp(3),"orderNumber" text,"currencyCode" text,status text);
 CREATE TABLE "CommercialOrderPayment" (id text PRIMARY KEY,"tenantId" text,"storeId" text,"orderId" text,"recordedByUserId" text,type text,"recordedAt" timestamp(3),"createdAt" timestamp(3),"amountMinor" bigint,method text);
 CREATE TABLE "StaffInvitationCommand" (id text PRIMARY KEY,"tenantId" text);
 CREATE TABLE "FinanceJournalEntry" (id text PRIMARY KEY,"bookId" text,"reversalOfId" text,"sourceKind" text);
 CREATE TABLE "BusinessActivityEvent" (id text PRIMARY KEY,"tenantId" text,"storeId" text,"financeBookId" text,type text,category text,"schemaVersion" integer,"businessEventKey" text,"payloadHash" text,"sourceKind" text,"sourceId" text,"sourceAction" text,"actorKind" text,"originChannel" text,"actorUserId" text,"actorMembershipId" text,"subjectUserId" text,"subjectMembershipId" text,"occurredAt" timestamp(3),"recordedAt" timestamp(3),"recordingOrigin" text,payload jsonb,"amountMinor" bigint,"currencyCode" text,"correlationKey" text,"correctionOfEventKey" text);
 CREATE INDEX ON "BusinessActivityEvent" ("tenantId","occurredAt",id);
 CREATE INDEX ON "BusinessActivityEvent" ("tenantId",type,"occurredAt",id);
 CREATE INDEX ON "BusinessActivityEvent" ("tenantId","sourceKind","sourceId");
 CREATE TABLE "BusinessActivityStoreScope" ("tenantId" text,"eventId" text,"storeId" text);
`)
const viewer = { tenantId: "tenant-a", viewerUserId: "owner" }
const input = {
  from: "2026-01-01T00:00:00Z",
  to: "2026-02-01T00:00:00Z",
  limit: 2,
}
const storeQuery = z
  .object({
    where: z
      .object({
        tenantId: z.string(),
        status: z.literal("ACTIVE").optional(),
        id: z.object({ in: z.array(z.string()) }).optional(),
      })
      .strict(),
    select: z
      .object({
        id: z.literal(true),
        name: z.literal(true),
        salesRepOrderVisibility: z.literal(true),
      })
      .strict(),
    orderBy: z.tuple([
      z.object({ name: z.literal("asc") }),
      z.object({ id: z.literal("asc") }),
    ]),
  })
  .strict()

beforeEach(async () => {
  await memory.exec(`TRUNCATE "BusinessActivityStoreScope","BusinessActivityEvent","CommercialOrderPayment","CommercialOrder","FinanceJournalEntry","StaffInvitationCommand","StaffStoreAssignment","TenantSubscription","SubscriptionPlan","Store","Membership","Tenant","User";
  INSERT INTO "User" VALUES ('owner','Owner',NULL),('cashier','Cashier',NULL),('other','Other',NULL);
  INSERT INTO "Tenant" VALUES ('tenant-a',true,'UTC','{}'),('tenant-b',true,'UTC','{}');
  INSERT INTO "Membership" VALUES ('member-owner','tenant-a','owner','OWNER','ACTIVE','LEGACY',1),('member-cashier','tenant-a','cashier','CASHIER','ACTIVE','SCOPED',1),('member-other','tenant-a','other','MANAGER','ACTIVE','LEGACY',1),('foreign-member','tenant-b','owner','OWNER','ACTIVE','LEGACY',1);
  INSERT INTO "Store" VALUES ('store-a','tenant-a','First','ACTIVE','OWN_SALES'),('store-all','tenant-a','Second','ACTIVE','ALL_STORE_ORDERS'),('foreign-store','tenant-b','Foreign','ACTIVE','ALL_STORE_ORDERS');
  INSERT INTO "StaffStoreAssignment" VALUES ('grant-a','tenant-a','member-cashier','store-a','CASHIER','ACTIVE'),('grant-all','tenant-a','member-cashier','store-all','CASHIER','ACTIVE');
  INSERT INTO "SubscriptionPlan" VALUES ('plan','starter');
  INSERT INTO "TenantSubscription" VALUES ('sub','tenant-a','plan','NONE','ACTIVE',NULL,NULL);
  INSERT INTO "CommercialOrder" VALUES ('own','tenant-a','store-a','cashier','2026-01-10','OWN-1','NGN','CONFIRMED'),('hidden','tenant-a','store-a','owner','2026-01-11','HIDDEN','NGN','CONFIRMED'),('shared','tenant-a','store-all','owner','2026-01-12','SHARED','NGN','CONFIRMED'),('foreign','tenant-b','foreign-store','owner','2026-01-13','FOREIGN','USD','CONFIRMED');
  INSERT INTO "CommercialOrderPayment" VALUES ('payment','tenant-a','store-a','own','cashier','PAYMENT','2026-01-14','2026-01-14',9007199254740993,'CASH'),('refund','tenant-a','store-a','own','cashier','REFUND','2026-01-14','2026-01-14',12500,'CASH');
  `)
})
async function record(
  id: string,
  extra: {
    tenant?: string
    type?: string
    category?: string
    actor?: string | null
    payload?: object
    at?: string
    recorded?: string
  } = {},
) {
  const actor = extra.actor === undefined ? "member-owner" : extra.actor
  await memory.query(
    `INSERT INTO "BusinessActivityEvent" (id,"tenantId","storeId",type,category,"schemaVersion","businessEventKey","payloadHash","sourceKind","sourceId","sourceAction","actorKind","originChannel","actorMembershipId","occurredAt","recordedAt","recordingOrigin",payload) VALUES ($1,$2,'store-a',$3,$4,1,$1,'hash','commercial_order',$1,'created',$5,'dashboard',$6,$7,$8,'snapshot',$9)`,
    [
      id,
      extra.tenant ?? "tenant-a",
      extra.type ?? "order.recorded",
      extra.category ?? "orders",
      actor ? "staff" : "unknown",
      actor,
      extra.at ?? "2026-01-15",
      extra.recorded ?? "2026-01-15",
      JSON.stringify(
        extra.payload ?? {
          orderId: "own",
          orderNumber: "SNAPSHOT",
          customerLabel: null,
          amount: { minor: "12345", currencyCode: "NGN" },
          status: "CONFIRMED",
        },
      ),
    ],
  )
  await memory.query(
    `INSERT INTO "BusinessActivityStoreScope" VALUES ($1,$2,'store-a')`,
    [extra.tenant ?? "tenant-a", id],
  )
}
async function invoke<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  const statements: Prisma.Sql[] = []
  const rowCounts: number[] = []
  const results: unknown[][] = []
  const value = await memory.transaction(async (pg) => {
    await pg.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
    const tx = {
      $queryRaw: async (
        query: Prisma.Sql | TemplateStringsArray,
        ...values: unknown[]
      ) => {
        const sql = "text" in query ? query : Prisma.sql(query, ...values)
        statements.push(sql)
        const rows = (await pg.query(sql.text, sql.values)).rows
        rowCounts.push(rows.length)
        results.push(rows)
        return rows
      },
      store: {
        findMany: async (args: unknown) => {
          const spec = storeQuery.parse(args)
          const clauses = [Prisma.sql`"tenantId"=${spec.where.tenantId}`]
          if (spec.where.status) clauses.push(Prisma.sql`status='ACTIVE'`)
          if (spec.where.id)
            clauses.push(Prisma.sql`id=ANY(${spec.where.id.in}::text[])`)
          const sql = Prisma.sql`SELECT id,name,"salesRepOrderVisibility" FROM "Store" WHERE ${Prisma.join(clauses, " AND ")} ORDER BY name ASC,id ASC`
          statements.push(sql)
          const rows = (await pg.query(sql.text, sql.values)).rows
          rowCounts.push(rows.length)
          results.push(rows)
          return rows
        },
      },
    } as unknown as Prisma.TransactionClient
    return work(tx)
  })
  return { value, statements, rowCounts, results }
}

function read(raw: BusinessActivityListInput = input, who = viewer) {
  return invoke((tx) => listBusinessActivityInTransaction(tx, who, raw))
}
function filters(
  raw: Parameters<typeof getBusinessActivityFiltersInTransaction>[2] = {},
  who = viewer,
) {
  return invoke((tx) => getBusinessActivityFiltersInTransaction(tx, who, raw))
}
async function people() {
  await memory.exec(`INSERT INTO "User" SELECT 'person-'||lpad(n::text,2,'0'), CASE WHEN n=0 THEN 'Literal%_\\ Person' ELSE repeat('Name ',60) END, CASE WHEN n=1 THEN 'Chosen display' ELSE NULL END FROM generate_series(0,29) n;
  INSERT INTO "Membership" SELECT 'person-'||lpad(n::text,2,'0'),'tenant-a','person-'||lpad(n::text,2,'0'),'MANAGER',CASE WHEN n=28 THEN 'REVOKED' ELSE 'ACTIVE' END,'LEGACY',1 FROM generate_series(0,29) n;`)
  for (let n = 0; n < 30; n++)
    await record(`person-event-${n}`, {
      actor: `person-${String(n).padStart(2, "0")}`,
    })
}

test("list plus exact count uses one projection statement after the unchanged scope reads", async () => {
  const { value, statements } = await read()
  expect(value.total).toBe(5)
  expect(value.items).toHaveLength(2)
  expect(value.nextCursor).not.toBeNull()
  expect(statements).toHaveLength(2)
})

test("both sort directions traverse tied legacy payments without duplicates and retain exact money", async () => {
  for (const sort of ["newest", "oldest"] as const) {
    let cursor: string | undefined
    const keys: string[] = []
    const items = []
    do {
      const { value } = await read({ ...input, sort, cursor })
      expect(value.total).toBe(5)
      keys.push(...value.items.map((row) => row.key))
      items.push(...value.items)
      cursor = value.nextCursor ?? undefined
    } while (cursor)
    expect(new Set(keys).size).toBe(5)
    expect(keys).toHaveLength(5)
    expect(
      items.find((row) => row.type === "payment.recorded")?.amount?.minor,
    ).toBe("9007199254740993")
    expect(
      items.find((row) => row.type === "payment.refund_recorded")?.amount
        ?.minor,
    ).toBe("-12500")
  }
})

test("zero rows and exhausted cursors retain exact totals without a fake event", async () => {
  const first = await read()
  if (!first.value.nextCursor) throw Error("Missing fixture cursor")
  const position = JSON.parse(
    Buffer.from(first.value.nextCursor, "base64url").toString(),
  )
  position.at = "2000-01-01T00:00:00.000Z"
  const empty = await read({
    ...input,
    cursor: Buffer.from(JSON.stringify(position)).toString("base64url"),
  })
  expect(empty.value.items).toEqual([])
  expect(empty.value.total).toBe(5)
  expect(empty.value.nextCursor).toBeNull()
  const none = await read({ ...input, q: "no-such-event" })
  expect(none.value.total).toBe(0)
  expect(none.value.items).toEqual([])
})

test("snapshot/legacy deduplication and recorded cutoff preserve a cursor's original universe", async () => {
  const first = await read({ ...input, limit: 1 })
  if (!first.value.nextCursor) throw Error("Missing snapshot cursor")
  await record("late", { recorded: "2099-01-01" })
  const second = await read({
    ...input,
    limit: 1,
    cursor: first.value.nextCursor,
  })
  expect(second.value.total).toBe(5)
  expect(second.value.snapshotAt).toBe(first.value.snapshotAt)
  expect(second.value.items.some((row) => row.key === "late")).toBe(false)
  await memory.exec(
    `DELETE FROM "BusinessActivityStoreScope"; DELETE FROM "BusinessActivityEvent"`,
  )
  await record("snapshot")
  const result = await read({ ...input, limit: 100 })
  expect(result.value.total).toBe(5)
  expect(
    result.value.items.find((row) => row.key === "snapshot")?.amount?.minor,
  ).toBe("12345")
  expect(
    result.value.items.filter((row) => row.type === "order.recorded"),
  ).toHaveLength(3)
})

test("scope, filters, actor search and finance visibility precede both paging and count", async () => {
  const own = { tenantId: "tenant-a", viewerUserId: "cashier" }
  const result = await read({ ...input, limit: 100 }, own)
  expect(result.value.total).toBe(4)
  expect(
    result.value.items.some((row) => row.subject?.label === "HIDDEN"),
  ).toBe(false)
  const cases: (Partial<BusinessActivityListInput> & { total: number })[] = [
    { q: "OWN-1", total: 3 },
    { categories: ["payments"], total: 2 },
    { types: ["payment.refund_recorded"], total: 1 },
    { actorMembershipId: "member-cashier", total: 3 },
    { storeIds: ["store-all"], total: 1 },
    { target: { kind: "order", id: "hidden" }, total: 1 },
    { q: "%", total: 0 },
  ]
  for (const { total, ...filter } of cases) {
    const page = await read({ ...input, ...filter, limit: 100 })
    expect(page.value.total).toBe(total)
    expect(page.value.items).toHaveLength(total)
  }
  await record("unknown", { actor: null })
  expect(
    (await read({ ...input, actorKind: "unknown", limit: 100 })).value.total,
  ).toBe(1)
  await expect(
    read({ ...input, storeIds: ["foreign-store"] }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" })
  const prior = await read(input, own)
  if (!prior.value.nextCursor) throw Error("Missing scope cursor")
  await memory.exec(
    `UPDATE "Membership" SET "staffAccessRevision"=2 WHERE id='member-cashier'`,
  )
  await expect(
    read({ ...input, cursor: prior.value.nextCursor }, own),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  await record("finance", {
    type: "finance.movement_recorded",
    category: "finance",
  })
  expect((await read({ ...input, categories: ["finance"] })).value.total).toBe(
    1,
  )
  await memory.exec(`UPDATE "SubscriptionPlan" SET key='free'`)
  expect((await read({ ...input, categories: ["finance"] })).value.total).toBe(
    0,
  )
  expect(
    (await read({ ...input, categories: ["finance"] }, own)).value.total,
  ).toBe(0)
  await memory.exec(
    `UPDATE "Membership" SET status='REVOKED' WHERE id='member-owner'`,
  )
  await expect(read()).rejects.toMatchObject({ code: "FORBIDDEN" })
})

test("large recorded history retains bounded decoding and source predicate pushdown", async () => {
  await memory.exec(`INSERT INTO "BusinessActivityEvent" (id,"tenantId","storeId",type,category,"schemaVersion","businessEventKey","payloadHash","sourceKind","sourceId","sourceAction","actorKind","originChannel","actorMembershipId","occurredAt","recordedAt","recordingOrigin",payload)
    SELECT 'bulk-'||n,'tenant-a','store-a','order.recorded','orders',1,'bulk-'||n,'hash','commercial_order','own','created','staff','dashboard','member-owner',CASE WHEN n<=1000 THEN '2026-01-20'::timestamp ELSE '2020-01-20'::timestamp END,'2026-01-20','snapshot',jsonb_build_object('orderId','own','orderNumber','BULK','customerLabel',NULL,'amount',jsonb_build_object('minor','12345','currencyCode','NGN'),'status','CONFIRMED') FROM generate_series(1,2000) n;
    ANALYZE "BusinessActivityEvent"`)
  const result = await read()
  expect(result.value.total).toBe(1004)
  expect(result.value.items).toHaveLength(2)
  expect(result.rowCounts.at(-1)).toBe(3)
  expect(result.statements).toHaveLength(2)
  const projection = result.statements[1]
  if (!projection) throw Error("Missing page projection")
  const plan = await memory.query(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${projection.text}`,
    projection.values,
  )
  expect(JSON.stringify(plan.rows)).not.toContain(
    '"CTE Name":"activitySources"',
  )
  // Presentation-only Finance lookups must enrich the selected page, not every
  // matching event. Count still scans its authorized universe independently.
  const explain = z
    .object({ "QUERY PLAN": z.array(z.object({ Plan: z.unknown() })) })
    .parse(plan.rows[0])
  const tree = explain["QUERY PLAN"][0]?.Plan
  let enriched = 0
  function aliases(raw: unknown): string[] {
    if (!raw || typeof raw !== "object") return []
    const part = z
      .object({
        Alias: z.string().optional(),
        Plans: z.array(z.unknown()).optional(),
      })
      .passthrough()
      .parse(raw)
    return [
      ...(part.Alias ? [part.Alias] : []),
      ...(part.Plans ?? []).flatMap(aliases),
    ]
  }
  function bounded(raw: unknown) {
    const part = z
      .object({
        "Node Type": z.string(),
        "Actual Rows": z.number(),
        Plans: z.array(z.unknown()).optional(),
      })
      .passthrough()
      .parse(raw)
    if (
      (part["Node Type"].includes("Join") ||
        part["Node Type"] === "Nested Loop") &&
      part.Plans?.some((child) => {
        const names = aliases(child)
        return names.length > 0 && names.every((name) => name === "fm")
      })
    ) {
      expect(part["Actual Rows"]).toBeLessThanOrEqual(input.limit + 1)
      enriched++
    }
    for (const child of part.Plans ?? []) bounded(child)
  }
  bounded(tree)
  expect(enriched).toBeGreaterThan(0)
})

test("filter actors and availability share one bounded projection after current scope", async () => {
  const result = await filters()
  expect(result.value.actors.map((actor) => actor.membershipId)).toEqual([
    "member-cashier",
    "member-owner",
  ])
  expect(
    result.value.types.find((type) => type.type === "order.recorded")
      ?.availability,
  ).toBe("legacy")
  expect(
    result.value.types.find((type) => type.type === "payment.refund_recorded")
      ?.availability,
  ).toBe("legacy")
  expect(result.statements).toHaveLength(2)
  expect(result.rowCounts.at(-1)).toBe(1)
})

test("person choices retain ordered paging, former people, display names and clipped names", async () => {
  await people()
  const first = await filters()
  expect(first.value.actors).toHaveLength(25)
  if (!first.value.actorNextCursor) throw Error("Missing actor cursor")
  const second = await filters({ actorCursor: first.value.actorNextCursor })
  expect(second.value.actors).toHaveLength(7)
  expect(second.value.actorNextCursor).toBeNull()
  const actors = [...first.value.actors, ...second.value.actors]
  const ids = actors.map((actor) => actor.membershipId)
  expect(new Set(ids).size).toBe(32)
  expect(ids).toEqual([...ids].sort())
  expect(
    actors.find((actor) => actor.membershipId === "person-28")?.isFormer,
  ).toBe(true)
  expect(actors.find((actor) => actor.membershipId === "person-01")?.name).toBe(
    "Chosen display",
  )
  expect(
    actors.find((actor) => actor.membershipId === "person-02")?.name,
  ).toHaveLength(240)
  expect(
    (await filters({ actorQuery: "Chosen" })).value.actors.map(
      (actor) => actor.membershipId,
    ),
  ).toEqual(["person-01"])
  expect(
    (await filters({ actorQuery: "%_" })).value.actors.map(
      (actor) => actor.membershipId,
    ),
  ).toEqual(["person-00"])
  expect((await filters({ actorQuery: "%' OR true --" })).value.actors).toEqual(
    [],
  )
})

test("filter availability preserves recorded precedence and ignores unavailable handlers and origin variants", async () => {
  await record("snapshot")
  await record("variant")
  await memory.exec(
    `UPDATE "BusinessActivityEvent" SET "recordingOrigin"='imported-fact' WHERE id='variant'`,
  )
  await record("future", { type: "future.unknown", category: "orders" })
  const options = (await filters()).value
  expect(
    options.types.find((type) => type.type === "order.recorded")?.availability,
  ).toBe("recorded")
  expect(
    options.types.find((type) => type.type === "payment.recorded")
      ?.availability,
  ).toBe("legacy")
  expect(
    options.types.some((type) => String(type.type) === "future.unknown"),
  ).toBe(false)
  await record("finance", {
    type: "finance.movement_recorded",
    category: "finance",
  })
  expect(
    (await filters()).value.types.find(
      (type) => type.type === "finance.movement_recorded",
    )?.availability,
  ).toBe("recorded")
  await memory.exec(`UPDATE "SubscriptionPlan" SET key='free'`)
  expect(
    (await filters()).value.types.some((type) => type.category === "finance"),
  ).toBe(false)
})

test("filter choices are derived only from currently visible events and fresh role/grants", async () => {
  const cashier = { tenantId: "tenant-a", viewerUserId: "cashier" }
  expect(
    (await filters({}, cashier)).value.actors.map(
      (actor) => actor.membershipId,
    ),
  ).toEqual(["member-cashier", "member-owner"])
  await memory.exec(
    `UPDATE "StaffStoreAssignment" SET status='REVOKED' WHERE id='grant-all'`,
  )
  const own = (await filters({}, cashier)).value
  expect(own.actors.map((actor) => actor.membershipId)).toEqual([
    "member-cashier",
  ])
  expect(own.scope).toBe("own")
  expect(own.canManageNotifications).toBe(false)
  expect(own.stores.map((store) => store.id)).toEqual(["store-a"])
  expect(
    own.types.every((type) => ["orders", "payments"].includes(type.category)),
  ).toBe(true)
  const foreign = (
    await filters({}, { tenantId: "tenant-b", viewerUserId: "owner" })
  ).value
  expect(foreign.stores.map((store) => store.id)).toEqual(["foreign-store"])
  expect(foreign.actors.map((actor) => actor.membershipId)).toEqual([
    "foreign-member",
  ])
  await memory.exec(
    `UPDATE "Membership" SET status='REVOKED' WHERE id='member-cashier'`,
  )
  await expect(filters({}, cashier)).rejects.toMatchObject({
    code: "FORBIDDEN",
  })
})

test("actor cursors reject changed search/access and malformed positions", async () => {
  await people()
  const first = (await filters()).value
  if (!first.actorNextCursor) throw Error("Missing actor cursor")
  await expect(
    filters({ actorCursor: first.actorNextCursor, actorQuery: "Name" }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  await memory.exec(
    `UPDATE "Membership" SET "staffAccessRevision"=2 WHERE id='member-owner'`,
  )
  await expect(
    filters({ actorCursor: first.actorNextCursor }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  await expect(
    filters({ actorCursor: "not-a-position" }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
})

test("empty actor or history results preserve scope and planned types without placeholder people", async () => {
  await memory.exec(`UPDATE "User" SET name=NULL,"displayName"=NULL`)
  const nameless = (await filters()).value
  expect(nameless.actors).toEqual([])
  expect(
    nameless.types.find((type) => type.type === "order.recorded")?.availability,
  ).toBe("legacy")
  await memory.exec(
    `DELETE FROM "CommercialOrderPayment"; DELETE FROM "CommercialOrder";`,
  )
  const empty = (await filters()).value
  expect(empty.actors).toEqual([])
  expect(empty.actorNextCursor).toBeNull()
  expect(empty.types.every((type) => type.availability === "planned")).toBe(
    true,
  )
  expect(empty.scope).toBe("business")
  expect(empty.canManageNotifications).toBe(true)
  expect(empty.timeZone).toBe("UTC")
})

test("type choices: catalog keeps planned types, available drops them, none skips them", async () => {
  await people()
  const catalog = (await filters()).value
  const available = (await filters({ types: "available" })).value
  const none = (await filters({ types: "none" })).value
  expect(catalog.types.some((type) => type.availability === "planned")).toBe(
    true,
  )
  expect(available.types).toEqual(
    catalog.types.filter((type) => type.availability !== "planned"),
  )
  expect(available.types.length).toBeGreaterThan(0)
  expect(none.types).toEqual([])
  expect(none.actors).toEqual(catalog.actors)
  expect(none.actorNextCursor).toBe(catalog.actorNextCursor)
})

test("filter projection bounds people and availability despite unknown types and arbitrary origins", async () => {
  await people()
  await memory.exec(`INSERT INTO "BusinessActivityEvent" (id,"tenantId","storeId",type,category,"schemaVersion","businessEventKey","payloadHash","sourceKind","sourceId","sourceAction","actorKind","originChannel","actorMembershipId","occurredAt","recordedAt","recordingOrigin",payload)
    SELECT 'origin-'||n,'tenant-a','store-a',CASE WHEN n<=500 THEN 'order.recorded' ELSE 'future.'||n END,'orders',1,'origin-'||n,'hash','commercial_order','own','created','staff','dashboard','member-owner','2026-01-20','2026-01-20','origin-'||n,'{}'::jsonb FROM generate_series(1,1000) n`)
  const result = await filters()
  const projected = z
    .object({
      actors: z.array(z.unknown()).max(26),
      types: z
        .array(z.object({ type: z.string(), recordingOrigin: z.string() }))
        .max(Object.keys(implementedBusinessEventHandlers).length * 2),
    })
    .parse(result.results.at(-1)?.[0])
  expect(projected.actors).toHaveLength(26)
  expect(
    projected.types.filter((type) => type.type === "order.recorded"),
  ).toHaveLength(2)
  expect(projected.types.some((type) => type.type.startsWith("future."))).toBe(
    false,
  )
  expect(
    result.value.types.find((type) => type.type === "order.recorded")
      ?.availability,
  ).toBe("recorded")
  const query = result.statements.at(-1)
  if (!query) throw Error("Missing filter projection")
  const plan = await memory.query(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query.text}`,
    query.values,
  )
  expect(JSON.stringify(plan.rows)).not.toContain(
    '"CTE Name":"activitySources"',
  )
})

test("actual list/filter entrypoints attribute admission, Store and projection work without retaining data", async () => {
  for (const kind of ["list", "filters"] as const) {
    let trace: PerformanceTrace | undefined
    const result = await withPerformanceTrace(
      "request",
      () =>
        invoke(async (tx) => {
          const db = {
            $transaction: async (
              work: (tx: Prisma.TransactionClient) => Promise<unknown>,
            ) => work(tx),
          } as unknown as PrismaClient
          if (kind === "list") await listBusinessActivity(db, viewer, input)
          else await getBusinessActivityFilters(db, viewer, {})
        }),
      (value) => {
        trace = value
      },
    )
    expect(result.statements).toHaveLength(2)
    expect(trace?.phases).toMatchObject({
      activityAdmission: { count: 1, failures: 0 },
      [kind === "list" ? "activityPageSql" : "activityFilterSql"]: {
        count: 1,
        failures: 0,
      },
      [kind === "list" ? "activityList" : "activityFilters"]: {
        count: 1,
        failures: 0,
      },
    })
    if (!trace) throw Error("Missing Activity trace")
    const header = formatPerformanceServerTiming(trace)
    for (const phase of [
      "activityAdmission",
      kind === "list" ? "activityPageSql" : "activityFilterSql",
      kind === "list" ? "activityList" : "activityFilters",
    ])
      expect(header).toContain(`ew_${phase};dur=`)
    expect(trace.phases).not.toHaveProperty("activityStores")
    expect(JSON.stringify(trace)).not.toContain("tenant-a")
    expect(JSON.stringify(trace)).not.toContain("OWN-1")
  }
})

test("tracing preserves access/cursor refusals and never starts a refused projection", async () => {
  let trace: PerformanceTrace | undefined
  await memory.exec(
    `UPDATE "Membership" SET status='REVOKED' WHERE id='member-owner'`,
  )
  await expect(
    withPerformanceTrace(
      "request",
      () => filters(),
      (value) => {
        trace = value
      },
    ),
  ).rejects.toMatchObject({ code: "FORBIDDEN" })
  expect(trace?.phases).toMatchObject({
    activityAdmission: { count: 1, failures: 0 },
  })
  expect(trace?.phases).not.toHaveProperty("activityStores")
  expect(trace?.phases).not.toHaveProperty("activityFilterSql")
  await memory.exec(
    `UPDATE "Membership" SET status='ACTIVE' WHERE id='member-owner'`,
  )
  await expect(
    withPerformanceTrace(
      "request",
      () => filters({ actorCursor: "invalid" }),
      (value) => {
        trace = value
      },
    ),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  expect(trace?.phases).toMatchObject({
    activityAdmission: { count: 1 },
  })
  expect(trace?.phases).not.toHaveProperty("activityFilterSql")
})

test("person-name and departed-person filters select their authorized page before enrichment", async () => {
  await record("newer-owner", {
    at: "2026-01-20",
    payload: {
      orderId: "hidden",
      orderNumber: "NEWER",
      customerLabel: null,
      amount: { minor: "100", currencyCode: "NGN" },
      status: "CONFIRMED",
    },
  })
  const first = await read({ ...input, q: "Cashier", limit: 1 })
  expect(first.value.total).toBe(3)
  expect(first.value.items).toHaveLength(1)
  expect(first.value.items[0]?.actor.name).toBe("Cashier")
  if (!first.value.nextCursor) throw Error("Missing person-filter cursor")
  const next = await read({
    ...input,
    q: "Cashier",
    limit: 1,
    cursor: first.value.nextCursor,
  })
  expect(next.value.total).toBe(3)
  expect(next.value.items[0]?.key).not.toBe(first.value.items[0]?.key)
  await record("departed", {
    actor: "removed-membership",
    at: "2026-01-21",
    payload: {
      orderId: "missing-order",
      orderNumber: "MISSING",
      customerLabel: null,
      amount: { minor: "100", currencyCode: "NGN" },
      status: "CONFIRMED",
    },
  })
  await memory.exec(
    `UPDATE "BusinessActivityEvent" SET "actorUserId"='departed-user' WHERE id='departed'`,
  )
  const unknown = await read({ ...input, actorKind: "unknown", limit: 1 })
  expect(unknown.value.total).toBe(1)
  expect(unknown.value.items[0]).toMatchObject({
    key: "departed",
    actor: { kind: "unknown", membershipId: null, coverage: "unavailable" },
    canOpen: false,
    currentStatus: null,
  })
})

test("bounded enrichment preserves staff/invitation/movement targets and unavailable links", async () => {
  await record("accepted", {
    type: "staff.invitation_accepted",
    category: "staff",
    payload: { membershipId: "member-other", role: "MANAGER" },
  })
  await record("invited", {
    type: "staff.invited",
    category: "staff",
    payload: {
      invitationId: "invitation",
      commandId: "invite-command",
      membershipId: "member-other",
      role: "MANAGER",
    },
  })
  const payload = {
    movementId: "movement",
    bookId: "book",
    movementKind: "TRANSFER",
    amount: { minor: "12500", currencyCode: "NGN" },
    fromAccountLabel: "Cash",
    toAccountLabel: "Bank",
  }
  await record("movement", {
    type: "finance.movement_recorded",
    category: "finance",
    payload,
  })
  await record("unavailable", {
    type: "finance.movement_recorded",
    category: "finance",
    payload: { ...payload, movementId: "missing" },
  })
  await memory.exec(
    `UPDATE "BusinessActivityEvent" SET "subjectMembershipId"='member-other' WHERE id='accepted'; UPDATE "BusinessActivityEvent" SET "financeBookId"='book' WHERE category='finance'; INSERT INTO "StaffInvitationCommand" VALUES ('invite-command','tenant-a'); INSERT INTO "FinanceJournalEntry" VALUES ('movement','book',NULL,'TRANSFER')`,
  )
  const result = (await read({ ...input, limit: 100 })).value
  for (const key of ["accepted", "invited", "movement"])
    expect(result.items.find((item) => item.key === key)?.canOpen).toBe(true)
  expect(
    result.items.find((item) => item.key === "movement")?.amount?.minor,
  ).toBe("12500")
  expect(result.items.find((item) => item.key === "unavailable")?.canOpen).toBe(
    false,
  )
  await memory.exec(
    `DELETE FROM "Membership" WHERE id='member-other'; DELETE FROM "StaffInvitationCommand"; UPDATE "FinanceJournalEntry" SET "sourceKind"='OTHER' WHERE id='movement'`,
  )
  const unavailable = (await read({ ...input, limit: 100 })).value
  expect(unavailable.total).toBe(result.total)
  for (const key of ["accepted", "invited", "movement"])
    expect(unavailable.items.find((item) => item.key === key)?.canOpen).toBe(
      false,
    )
})

test("read projection leaves unused source hashes and command metadata in the database", async () => {
  await record("snapshot")
  await memory.exec(
    `UPDATE "BusinessActivityEvent" SET "payloadHash"='unused-metadata-sentinel',"businessEventKey"='unused-metadata-sentinel',"sourceId"='unused-metadata-sentinel' WHERE id='snapshot'`,
  )
  const result = await read({ ...input, limit: 100 })
  const raw = JSON.stringify(result.results.at(-1), (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  )
  expect(raw).not.toContain("unused-metadata-sentinel")
  expect(
    result.value.items.find((item) => item.key === "snapshot"),
  ).toMatchObject({
    canOpen: true,
    amount: { minor: "12345", currencyCode: "NGN" },
  })
  const detail = await invoke((tx) =>
    getBusinessActivityInTransaction(tx, viewer, "snapshot"),
  )
  const listed = result.value.items.find((item) => item.key === "snapshot")
  if (!listed) throw Error("Missing recorded event")
  expect(detail.value.event).toEqual(listed)
  expect(JSON.stringify(detail.results.at(-1))).not.toContain(
    "unused-metadata-sentinel",
  )
})
