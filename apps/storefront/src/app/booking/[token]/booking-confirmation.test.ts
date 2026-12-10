import { afterEach, expect, mock, test } from "bun:test"
import { TRPCClientError } from "@trpc/client"

const confirm = mock()
const hold = mock()
mock.module("@/trpc/server", () => ({
  trpc: {
    serviceCommerce: {
      publicConfirmBooking: { mutate: confirm },
      publicHoldBookingSlot: { mutate: hold },
    },
  },
}))

const { submitPublicBooking } = await import("./actions")

const expiry = "2099-01-01T12:00:00.000Z"
const held = {
  clientOperationId: "first-operation",
  confirmToken: "test-confirm-token",
  expiresAt: expiry,
  holdId: "first-hold",
  kind: "held" as const,
  message: "Confirm your appointment",
}
const result = {
  accessToken: "test-manage-token",
  endAt: new Date("2099-01-01T13:30:00.000Z"),
  paymentStatus: "not_required",
  resourceLabel: "Test resource",
  startAt: new Date("2099-01-01T13:00:00.000Z"),
  status: "confirmed",
  timezone: "UTC",
}

function confirmForm(clientOperationId = held.clientOperationId) {
  const form = new FormData()
  form.set("intent", "confirm")
  form.set("accessToken", held.confirmToken)
  form.set("clientOperationId", clientOperationId)
  return form
}

afterEach(() => {
  confirm.mockReset()
  hold.mockReset()
})

test("a transport failure retains the hold and retry confirms with the same request", async () => {
  confirm
    .mockRejectedValueOnce(new TRPCClientError("internal transport detail"))
    .mockResolvedValueOnce(result)

  const retry = await submitPublicBooking(held, confirmForm())
  expect(retry).toEqual({
    ...held,
    retryMessage:
      "Confirmation is temporarily unavailable. Try again to check your booking.",
  })
  const confirmed = await submitPublicBooking(retry, confirmForm())
  expect(confirmed).toMatchObject({
    kind: "confirmed",
    manageAccessToken: result.accessToken,
  })
  const request = {
    accessToken: held.confirmToken,
    clientOperationId: held.clientOperationId,
    holdId: held.holdId,
  }
  expect(confirm.mock.calls).toEqual([[request], [request]])
})

test("server rejection of an expired hold returns to availability and accepts a fresh hold", async () => {
  const unavailable = TRPCClientError.from({
    error: {
      code: -32004,
      data: { code: "NOT_FOUND", httpStatus: 404 },
      message: "This booking action is unavailable.",
    },
  })
  confirm.mockRejectedValueOnce(unavailable)
  const expired = await submitPublicBooking(
    { ...held, expiresAt: "2000-01-01T12:00:00.000Z" },
    confirmForm(),
  )
  expect(expired).toEqual({
    clientOperationId: held.clientOperationId,
    kind: "expired",
    message: "Your hold expired. Choose an available time to try again.",
  })
  await expect(submitPublicBooking(expired, confirmForm())).resolves.toEqual(
    expired,
  )
  expect(confirm).toHaveBeenCalledTimes(1)

  hold.mockResolvedValueOnce({
    accessToken: "new-confirm-token",
    expiresAt: new Date(expiry),
    id: "new-hold",
  })
  const form = new FormData()
  form.set("intent", "hold")
  form.set("accessToken", "test-booking-link")
  form.set("clientOperationId", "fresh-operation")
  form.set("offeringId", "test-offering")
  form.set("resourceId", "test-resource")
  form.set("expectedConfigurationRevision", "1")
  form.set("slotStartAt", result.startAt.toISOString())
  form.set("slotEndAt", result.endAt.toISOString())

  const fresh = await submitPublicBooking(expired, form)
  expect(fresh).toMatchObject({
    clientOperationId: "fresh-operation",
    holdId: "new-hold",
    kind: "held",
  })
  expect(hold).toHaveBeenCalledWith(
    expect.objectContaining({ clientOperationId: "fresh-operation" }),
  )
})

test("an already confirmed result survives a queued duplicate with no second API call", async () => {
  confirm.mockResolvedValueOnce(result)

  const confirmed = await submitPublicBooking(held, confirmForm())
  expect(confirmed.kind).toBe("confirmed")
  await expect(submitPublicBooking(confirmed, confirmForm())).resolves.toEqual(
    confirmed,
  )
  expect(confirm).toHaveBeenCalledTimes(1)
})
