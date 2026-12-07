import { describe, expect, test } from "bun:test"
import { catalogAiSuggestionTerms } from "@ewatrade/db/catalog-ai-images"
import type { ResolvedAssistantModel } from "../assistant/model-resolution"
import {
  CATALOG_AI_SUGGESTION_MAX,
  chooseCatalogAiSuggestions,
  rehearsalCatalogAiSuggestions,
} from "./ai-image-suggestions"

const model = {
  model: {},
  provider: "deepseek",
  modelId: "test",
  providerOptions: {},
  rehearsal: false,
} as unknown as ResolvedAssistantModel

const facts = {
  kind: "PRODUCT" as const,
  name: "Crate of eggs",
  description: "30 fresh eggs",
  category: "Eggs",
}
const candidates = ["a1", "a2", "a3"].map((assetId) => ({
  assetId,
  facts: { name: `Eggs ${assetId}`, description: "", category: "Eggs" },
}))

describe("catalog AI image suggestions", () => {
  test("keeps only offered IDs, once, in the model's order", async () => {
    let prompt = ""
    const result = await chooseCatalogAiSuggestions(
      { facts, candidates },
      {
        model,
        call: async (input) => {
          prompt = input.prompt
          return { input: { imageIds: ["a3", "invented", "a1", "a3"] } }
        },
      },
    )
    expect(result.assetIds).toEqual(["a3", "a1"])
    const sent = JSON.parse(prompt)
    expect(sent.merchantItem.title).toBe("Crate of eggs")
    expect(sent.candidates.map((entry: { id: string }) => entry.id)).toEqual([
      "a1",
      "a2",
      "a3",
    ])
  })

  test("makes no call without candidates", async () => {
    let called = false
    const result = await chooseCatalogAiSuggestions(
      { facts, candidates: [] },
      {
        model,
        call: async () => {
          called = true
          return { input: { imageIds: [] } }
        },
      },
    )
    expect(called).toBe(false)
    expect(result.assetIds).toEqual([])
  })

  test("rejects a malformed tool input", async () => {
    await expect(
      chooseCatalogAiSuggestions(
        { facts, candidates },
        { model, call: async () => ({ input: { ids: ["a1"] } }) },
      ),
    ).rejects.toThrow()
  })

  test("rehearsal keeps the query ranking, capped", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      assetId: `r${index}`,
      facts: { name: "Eggs", description: "", category: "Eggs" },
    }))
    expect(rehearsalCatalogAiSuggestions(many)).toHaveLength(
      CATALOG_AI_SUGGESTION_MAX,
    )
  })

  test("search words come from name and category", () => {
    expect(
      catalogAiSuggestionTerms({ name: "Crate of eggs", category: "Eggs" }),
    ).toEqual(["crate", "eggs"])
  })
})
