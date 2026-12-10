"use server"

import { trpc } from "@/trpc/server"
import { isTRPCClientError } from "@trpc/client"
import {
  type PublicBookingActionState,
  publicBookingFailureMessage,
  reduceBookingConfirmation,
} from "./booking-public-state"

function text(data: FormData, key: string) {
  const value = data.get(key)
  return typeof value === "string" ? value.trim() : ""
}

export async function submitPublicBooking(
  previous: PublicBookingActionState,
  data: FormData,
): Promise<PublicBookingActionState> {
  const intent = text(data, "intent")
  const accessToken = text(data, "accessToken")
  const clientOperationId = text(data, "clientOperationId")
  if (intent === "confirm") {
    return confirmPublicBooking(previous, { accessToken, clientOperationId })
  }
  if (!accessToken || !clientOperationId) {
    return { kind: "error", message: "This booking action is unavailable." }
  }
  try {
    if (intent === "hold") {
      const resourceId = text(data, "resourceId")
      const slotStartAt = new Date(text(data, "slotStartAt"))
      const slotEndAt = new Date(text(data, "slotEndAt"))
      const expectedConfigurationRevision = Number(
        text(data, "expectedConfigurationRevision"),
      )
      if (
        !resourceId ||
        !Number.isInteger(expectedConfigurationRevision) ||
        Number.isNaN(slotStartAt.getTime()) ||
        Number.isNaN(slotEndAt.getTime())
      ) {
        return {
          kind: "error",
          message: "Choose an available appointment time.",
        }
      }
      const hold = await trpc.serviceCommerce.publicHoldBookingSlot.mutate({
        accessToken,
        clientOperationId,
        expectedConfigurationRevision,
        offeringId: text(data, "offeringId"),
        quantity: 1,
        resourceId,
        slotEndAt,
        slotStartAt,
      })
      if (!hold.accessToken) {
        return {
          kind: "error",
          message: "The selected time could not be held. Choose another slot.",
        }
      }
      return {
        clientOperationId,
        confirmToken: hold.accessToken,
        expiresAt: hold.expiresAt.toISOString(),
        holdId: hold.id,
        kind: "held",
        message:
          "Your selected time is held briefly. Confirm it before the hold expires.",
      }
    }
    if (intent === "cancel") {
      const bookingId = text(data, "bookingId")
      const expectedRevision = Number(text(data, "expectedRevision"))
      if (!bookingId || !Number.isInteger(expectedRevision)) {
        return { kind: "error", message: "This booking action is unavailable." }
      }
      await trpc.serviceCommerce.publicReviseBooking.mutate({
        accessToken,
        bookingId,
        clientOperationId,
        expectedRevision,
        operation: "cancel",
        reasonCode: "customer_cancelled",
      })
      return {
        kind: "cancelled",
        message:
          "Your appointment was cancelled. The business will apply its refund policy if payment was collected.",
      }
    }
    if (intent === "reschedule") {
      const bookingId = text(data, "bookingId")
      const expectedRevision = Number(text(data, "expectedRevision"))
      const slotStartAt = new Date(text(data, "slotStartAt"))
      const slotEndAt = new Date(text(data, "slotEndAt"))
      const resourceId = text(data, "resourceId")
      if (
        !bookingId ||
        !resourceId ||
        !Number.isInteger(expectedRevision) ||
        Number.isNaN(slotStartAt.getTime()) ||
        Number.isNaN(slotEndAt.getTime())
      ) {
        return {
          kind: "error",
          message: "Choose another available appointment time.",
        }
      }
      const result = await trpc.serviceCommerce.publicReviseBooking.mutate({
        accessToken,
        bookingId,
        clientOperationId,
        expectedRevision,
        newSlotEndAt: slotEndAt,
        newSlotStartAt: slotStartAt,
        operation: "reschedule",
        reasonCode: "customer_rescheduled",
        resourceId,
      })
      return {
        booking: {
          endAt: result.endAt.toISOString(),
          id: result.id,
          nextOperations: [...result.nextOperations],
          paymentStatus: result.paymentStatus,
          resourceLabel: result.resourceLabel,
          revision: result.revision,
          startAt: result.startAt.toISOString(),
          status: result.status,
          timezone: result.timezone,
        },
        kind: "managed",
        manageAccessToken: result.accessToken,
        message: "Your appointment was rescheduled.",
      }
    }
    return { kind: "error", message: "Choose an available appointment time." }
  } catch (error) {
    return { kind: "error", message: publicBookingFailureMessage(error) }
  }
}

async function confirmPublicBooking(
  previous: PublicBookingActionState,
  input: { accessToken: string; clientOperationId: string },
): Promise<PublicBookingActionState> {
  const { request, state } = reduceBookingConfirmation(previous, {
    type: "confirm-requested",
    ...input,
  })
  if (!request) return state

  try {
    const result =
      await trpc.serviceCommerce.publicConfirmBooking.mutate(request)
    return reduceBookingConfirmation(state, {
      type: "confirm-succeeded",
      booking: {
        endAt: result.endAt.toISOString(),
        paymentStatus: result.paymentStatus,
        resourceLabel: result.resourceLabel,
        startAt: result.startAt.toISOString(),
        status: result.status,
        timezone: result.timezone,
      },
      manageAccessToken: result.accessToken,
    }).state
  } catch (error) {
    const code = isTRPCClientError(error) ? error.data?.code : undefined
    const retryable =
      !code ||
      code === "SERVICE_UNAVAILABLE" ||
      code === "INTERNAL_SERVER_ERROR" ||
      code === "TIMEOUT" ||
      code === "BAD_GATEWAY" ||
      code === "GATEWAY_TIMEOUT"
    return reduceBookingConfirmation(state, {
      type: "confirm-failed",
      failure: retryable
        ? "retryable"
        : code === "NOT_FOUND"
          ? "unavailable"
          : "rejected",
      now: Date.now(),
    }).state
  }
}
