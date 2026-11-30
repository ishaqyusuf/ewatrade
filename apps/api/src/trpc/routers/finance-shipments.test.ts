import { expect, test } from "bun:test"
import { CatalogError, FinanceError } from "@ewatrade/db/queries"
import { toPublicError } from "@ewatrade/errors"
import { createCallerFactory } from "../init"
import { financeRouter } from "./finance"

const createCaller = createCallerFactory(financeRouter)
const confirm = {
  bookId: "book-1",
  clientCommandId: "confirm-1",
  shipmentId: "shipment-1",
  expectedRevision: 2,
}

function failingCaller(failure: Error) {
  const db = new Proxy(
    {},
    {
      get() {
        return async () => {
          throw failure
        }
      },
    },
  )
  return createCaller({
    db,
    requestHeaders: new Headers(),
    requestId: "finance-shipments-test",
    session: {
      session: { id: "session-1", token: "session-token" },
      user: { id: "session-actor" },
    },
    tenantContext: {
      tenant: { id: "session-tenant", qaPurgeStartedAt: null },
      membership: { id: "membership-1", role: "OWNER" },
    },
  } as never)
}

async function publicErrorOf(failure: Error) {
  const error = await failingCaller(failure)
    .shipments.confirm(confirm)
    .catch((cause: unknown) => cause)
  return {
    trpcCode: (error as { code?: string }).code,
    ...toPublicError(error),
  }
}

test("shipment refusals reach the person in their own words", async () => {
  expect(
    await publicErrorOf(
      new FinanceError(
        "INVALID_JOURNAL",
        "Allocate all shipment freight across the lines.",
      ),
    ),
  ).toMatchObject({
    trpcCode: "BAD_REQUEST",
    code: "RULE_REJECTED",
    message: "Allocate all shipment freight across the lines.",
  })
  expect(
    await publicErrorOf(
      new FinanceError("CONFLICT", "The shipment changed. Review it again."),
    ),
  ).toMatchObject({
    trpcCode: "CONFLICT",
    message: "The shipment changed. Review it again.",
  })
  expect(
    await publicErrorOf(
      new CatalogError("REVISION_CONFLICT", "Stock changed. Review it again."),
    ),
  ).toMatchObject({
    trpcCode: "CONFLICT",
    message: "Stock changed. Review it again.",
  })
})

test("not-found and unexpected shipment errors keep their fixed public text", async () => {
  const missing = await publicErrorOf(
    new FinanceError("NOT_FOUND", "Shipment not found."),
  )
  expect(missing).toMatchObject({ trpcCode: "NOT_FOUND", code: "NOT_FOUND" })
  const crash = await publicErrorOf(new Error("connection reset by peer"))
  expect(crash.message).not.toContain("connection reset")
})
