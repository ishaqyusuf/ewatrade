import { expect, test } from "bun:test"
import { MARKETING_OFFERS } from "./marketing-offers"

test("plan benefits do not promise live access to the demo channels", () => {
  for (const plan of MARKETING_OFFERS) {
    for (const feature of plan.included) {
      expect(feature).not.toMatch(/Assistant.*(WhatsApp|Telegram)/i)
      if (feature.includes("WhatsApp"))
        expect(feature).toContain("where available")
    }
  }
})
