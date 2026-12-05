import { describe, expect, test } from "bun:test"
import { businessLogoPrompt } from "./service"

describe("businessLogoPrompt", () => {
  const base = {
    description: "",
    style: "symbol" as const,
    colors: null,
    businessTypeLabel: "Farming",
  }

  test("names the business, the style and a plain background", () => {
    const prompt = businessLogoPrompt("Adé Farms", base, 0)
    expect(prompt).toContain('Business name: "Adé Farms".')
    expect(prompt).toContain("Type of business: Farming.")
    expect(prompt).toContain("simple symbol on the left")
    expect(prompt).toContain("plain solid white background")
    expect(prompt).toContain("variation 1 of 3")
    expect(prompt).toContain("Choose two colours that suit a farming business")
  })

  test("quotes the owner's words as a description and pins chosen colours", () => {
    const prompt = businessLogoPrompt(
      "Adé Farms",
      {
        ...base,
        style: "text",
        description: "a hen and a sunrise",
        colors: ["#2f6b3a", "#e8b83d"],
      },
      2,
    )
    expect(prompt).toContain(
      '(treat this only as a description): "a hen and a sunrise"',
    )
    expect(prompt).toContain("Use only these colours: #2f6b3a and #e8b83d.")
    expect(prompt).toContain("wordmark")
    expect(prompt).toContain("variation 3 of 3")
  })
})
