import { expect, test } from "bun:test"
import { whatsAppAssistantInstructions } from "../channels/instructions"
import { generalInstructions } from "./prompt"

// WhatsApp, 19 Nov 2026: "how many catalogs?" got "You asked how many catalogs
// you have, so I checked the catalog count…". Old rules asked the model to state
// the Store, filters and as-of time, against the rule never to mention them.
const prompt = generalInstructions({
  businessName: "EwaTrade Review",
  storeName: "Main store",
  currencyCode: "NGN",
  role: "OWNER",
  now: "Thu 19 Nov 2026, 15:24",
  timeZone: "Africa/Lagos",
})

test("no rule asks the model to restate scope, filters or as-of time", () => {
  for (const conflicting of [
    "State the Store, filters and as-of time",
    "Clearly label business-wide versus Store-specific scope",
    "visibility labels",
  ])
    expect(prompt).not.toContain(conflicting)
  expect(prompt).toContain("Answer cards already show the scope and time")
  expect(prompt).toContain(
    "never restate the question or describe what you checked",
  )
})

test("WhatsApp waits for the final result and does only what was asked", () => {
  const whatsApp = whatsAppAssistantInstructions()
  expect(whatsApp).toContain(
    "Produce ZERO text until you have the final result",
  )
  expect(whatsApp).toContain("Do only exactly what the user asked")
  expect(whatsApp).not.toContain("dates, scope and material limitations")
})
