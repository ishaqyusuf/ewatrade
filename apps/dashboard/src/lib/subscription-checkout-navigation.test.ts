import { expect, test } from "bun:test"
import {
  type PaystackReturnStep,
  isPaystackSubscriptionReturn,
  nextPaystackReturnStep,
  openSubscriptionCheckout,
} from "./subscription-checkout-navigation"

function run(checkoutUrl: string | null, status = "provider_not_configured") {
  const visits: string[] = []
  const notices: string[] = []
  const errors: string[] = []
  openSubscriptionCheckout(
    { checkoutUrl, intent: { status }, message: "Checkout is unavailable." },
    {
      navigate: (url) => visits.push(url),
      notify: (message) => notices.push(message),
      error: (message) => errors.push(message),
    },
  )
  return { visits, notices, errors }
}

test("a payable server checkout navigates without claiming payment success", () => {
  const url = "https://checkout.paystack.com/example-session"
  expect(run(url)).toEqual({ visits: [url], notices: [], errors: [] })
})

test("an unavailable provider shows an error and never navigates", () => {
  expect(run(null)).toEqual({
    visits: [],
    notices: [],
    errors: ["Checkout is unavailable."],
  })
})

test("an already active plan remains an informational result", () => {
  expect(run(null, "active_plan")).toEqual({
    visits: [],
    notices: ["Checkout is unavailable."],
    errors: [],
  })
})

test("invalid payment destinations fail without leaving the dashboard", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,checkout",
    "http://checkout.paystack.com/session",
    "https://user:password@checkout.paystack.com/session",
    "//checkout.paystack.com/session",
    "/settings/billing",
  ]) {
    const result = run(url)
    expect(result.visits).toEqual([])
    expect(result.notices).toEqual([])
    expect(result.errors).toHaveLength(1)
  }
})

test("only a subscription checkout reference counts as a Paystack return", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e"
  expect(
    isPaystackSubscriptionReturn(`?trxref=ewasub-${id}&reference=ewasub-${id}`),
  ).toBe(true)
  expect(isPaystackSubscriptionReturn("")).toBe(false)
  expect(isPaystackSubscriptionReturn("?reference=domain-123")).toBe(false)
})

/** Drives the return steps the way the page's effect does, settling each time. */
function walkReturn(
  search: string,
  billing: { pending: boolean; hasSubscription: boolean; covered: boolean },
  afterCheck = billing,
) {
  const actions: string[] = []
  let step: PaystackReturnStep = "unknown"
  let current = billing
  for (let guard = 0; guard < 6 && step !== "done"; guard++) {
    const { next, action } = nextPaystackReturnStep(step, current, search)
    if (action !== "none") actions.push(action)
    step = next
    // A verified payment refreshes the page data and resumes at "apply".
    if (action === "check_payment") {
      current = afterCheck
      step = "apply"
    }
  }
  return actions
}
const ret =
  "?trxref=ewasub-5e882a1e-d161-44cc-844c-4c0e94410001&reference=ewasub-5e882a1e-d161-44cc-844c-4c0e94410001"

test("back from Paystack a pending payment is checked, then the plan is applied to this business", () => {
  expect(
    walkReturn(
      ret,
      { pending: true, hasSubscription: false, covered: false },
      { pending: false, hasSubscription: true, covered: false },
    ),
  ).toEqual(["clear_url", "check_payment", "apply_plan"])
})

test("when the webhook already recorded the payment the return only applies the plan", () => {
  expect(
    walkReturn(ret, { pending: false, hasSubscription: true, covered: false }),
  ).toEqual(["clear_url", "apply_plan"])
  expect(
    walkReturn(ret, { pending: false, hasSubscription: true, covered: true }),
  ).toEqual(["clear_url"])
})

test("an ordinary visit to Plan and billing neither checks a payment nor applies a plan", () => {
  for (const search of ["", "?reference=order-1", "?tab=plans"])
    expect(
      walkReturn(search, {
        pending: true,
        hasSubscription: true,
        covered: false,
      }),
    ).toEqual([])
})
