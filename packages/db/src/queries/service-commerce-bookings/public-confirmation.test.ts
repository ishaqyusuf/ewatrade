import { expect, test } from "bun:test"

import { Prisma, type PrismaClient } from "../../../generated/prisma/client"
import { allowedServiceCommercePolicyDecisionRows } from "../test-helpers/service-commerce-policy"
import { bookingConfirmationCommandHash } from "./booking-command-inputs"
import { confirmServiceCommerceBooking } from "./lifecycle"
import { bookingTokenDigest } from "./shared"

const scope = { storeId: "store-1", tenantId: "tenant-1" }
const source = { id: "request-1", kind: "service" as const }
const now = new Date("2099-02-03T08:00:00.000Z")

function issueCapabilityToken(input: { clientOperationId: string }) {
  return `capability:${input.clientOperationId}`
}

test("a rotated public confirmation capability can replay only its own original booking", async () => {
  const input = {
    ...scope,
    accessToken: "test-confirm-capability",
    clientOperationId: "original-confirmation",
    holdId: "hold-1",
    issueCapabilityToken,
    now,
    protectRecipient: () => "encrypted-contact",
    source,
  }
  const booking = {
    holdId: input.holdId,
    payloadHash: bookingConfirmationCommandHash(input),
    endAt: new Date("2099-02-03T11:00:00.000Z"),
    id: "booking-1",
    paymentStatus: "NOT_REQUIRED",
    revision: 0,
    startAt: new Date("2099-02-03T10:00:00.000Z"),
    status: "CONFIRMED",
    timezoneSnapshot: "UTC",
  }
  const capabilityReads: unknown[] = []
  const tx = {
    serviceCommercePolicyAuditEvent: { createMany: async () => ({ count: 1 }) },
    serviceCommercePolicyDecision: {
      findMany: async () => allowedServiceCommercePolicyDecisionRows(),
    },
    serviceCommerceStoreProfile: {
      findFirst: async () => ({ bookingEnabled: true }),
    },
    serviceBooking: {
      findFirst: async ({ where }: { where: { clientBookingId: string } }) =>
        where.clientBookingId === input.clientOperationId ? booking : null,
    },
    serviceBookingAccessCapability: {
      findFirst: async ({
        where,
      }: { where: { purpose?: string; hold?: { id: string } } }) => {
        capabilityReads.push(where)
        if (where.purpose !== "CONFIRM") {
          return {
            tokenDigest: bookingTokenDigest(
              "capability:original-confirmation:manage",
            ),
          }
        }
        return where.hold?.id === input.holdId
          ? { ...scope, sourceId: source.id, status: "ROTATED" }
          : null
      },
    },
    serviceBookingNotificationIntent: { findMany: async () => [] },
    serviceRequest: {
      findFirst: async () => ({ id: source.id, status: "SUBMITTED" }),
    },
    store: { findFirst: async () => ({ countryCode: "NG" }) },
  }
  const db = {
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
  } as unknown as PrismaClient

  await expect(confirmServiceCommerceBooking(db, input)).resolves.toMatchObject(
    {
      accessToken: "capability:original-confirmation:manage",
      id: booking.id,
    },
  )
  await expect(
    confirmServiceCommerceBooking(db, {
      ...input,
      clientOperationId: "new-operation",
    }),
  ).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" })
  await expect(
    confirmServiceCommerceBooking(db, {
      ...input,
      holdId: "different-hold",
    }),
  ).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" })

  const competingDb = {
    $transaction: async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        "Concurrent confirmation",
        {
          clientVersion: "test",
          code: "P2034",
        },
      )
    },
  } as unknown as PrismaClient
  await expect(
    confirmServiceCommerceBooking(competingDb, input),
  ).rejects.toMatchObject({
    code: "BOOKING_CONFIRMATION_RETRYABLE",
  })

  expect(capabilityReads[0]).toMatchObject({
    hold: { id: input.holdId },
    status: { in: ["ACTIVE", "ROTATED"] },
    tokenDigest: bookingTokenDigest(input.accessToken),
  })
})
