export type PublicBookingActionState =
  | { kind: "idle"; message: null }
  | { kind: "error"; message: string }
  | {
      clientOperationId?: string
      confirmToken: string
      expiresAt: string
      holdId: string
      kind: "held"
      message: string
      retryMessage?: string
    }
  | {
      booking: {
        endAt: string
        paymentStatus: string
        resourceLabel: string | null
        startAt: string
        status: string
        timezone: string
      }
      kind: "confirmed"
      manageAccessToken: string | null
      message: string
    }
  | {
      booking: {
        endAt: string
        id: string
        nextOperations: string[]
        paymentStatus: string
        resourceLabel: string | null
        revision: number
        startAt: string
        status: string
        timezone: string
      }
      kind: "managed"
      manageAccessToken: string | null
      message: string
    }
  | { kind: "cancelled"; message: string }
  | { kind: "expired"; clientOperationId?: string; message: string }

type ConfirmationRequest = {
  accessToken: string
  clientOperationId: string
  holdId: string
}

type ConfirmationEvent =
  | {
      type: "confirm-requested"
      accessToken: string
      clientOperationId: string
    }
  | {
      type: "confirm-succeeded"
      booking: Extract<
        PublicBookingActionState,
        { kind: "confirmed" }
      >["booking"]
      manageAccessToken: string | null
    }
  | {
      type: "confirm-failed"
      failure: "retryable" | "unavailable" | "rejected"
      now: number
    }

export function reduceBookingConfirmation(
  state: PublicBookingActionState,
  event: ConfirmationEvent,
): { state: PublicBookingActionState; request?: ConfirmationRequest } {
  if (state.kind !== "held") return { state }

  switch (event.type) {
    case "confirm-requested": {
      const clientOperationId =
        state.clientOperationId ?? event.clientOperationId
      if (
        state.confirmToken !== event.accessToken ||
        !clientOperationId ||
        clientOperationId !== event.clientOperationId
      ) {
        return { state }
      }
      return {
        state: { ...state, clientOperationId },
        request: {
          accessToken: state.confirmToken,
          clientOperationId,
          holdId: state.holdId,
        },
      }
    }
    case "confirm-succeeded":
      return {
        state: {
          booking: event.booking,
          kind: "confirmed",
          manageAccessToken: event.manageAccessToken,
          message: "Your appointment is confirmed.",
        },
      }
    case "confirm-failed":
      if (event.failure === "retryable") {
        return {
          state: {
            ...state,
            retryMessage:
              "Confirmation is temporarily unavailable. Try again to check your booking.",
          },
        }
      }
      if (
        event.failure === "unavailable" &&
        event.now >= Date.parse(state.expiresAt)
      ) {
        return {
          state: {
            clientOperationId: state.clientOperationId,
            kind: "expired",
            message: state.retryMessage
              ? "Your hold expired. If you already confirmed, check for a booking confirmation before choosing another time."
              : "Your hold expired. Choose an available time to try again.",
          },
        }
      }
      return {
        state: {
          kind: "error",
          message:
            "This booking action is unavailable right now. Refresh and try again.",
        },
      }
  }
}

export function publicBookingFailureMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : ""
  if (message.includes("no longer available") || message.includes("capacity")) {
    return "That time is no longer available. Choose another slot and try again."
  }
  if (message.includes("changed") || message.includes("expired")) {
    return "This booking link or availability changed. Refresh available times and try again."
  }
  return "This booking action is unavailable right now. Refresh and try again."
}

const BOOKING_PAGE_WINDOW_MS = 7 * 86_400_000

export function publicBookingWindowStart(
  value: string | string[] | undefined,
  now = new Date(),
) {
  const raw = Array.isArray(value) ? value[0] : value
  const requested = raw ? new Date(raw) : now
  if (Number.isNaN(requested.getTime()) || requested < now) return now
  return requested
}

export function publicBookingWindow(start: Date, now = new Date()) {
  return {
    next: new Date(start.getTime() + BOOKING_PAGE_WINDOW_MS),
    previous: new Date(
      Math.max(now.getTime(), start.getTime() - BOOKING_PAGE_WINDOW_MS),
    ),
    to: new Date(start.getTime() + BOOKING_PAGE_WINDOW_MS),
  }
}
