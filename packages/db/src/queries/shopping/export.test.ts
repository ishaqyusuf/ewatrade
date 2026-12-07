import { expect, test } from "bun:test"
import { csvField, exportShoppingPricesCsv, toCsv } from "./export"

test("CSV fields are quoted when needed and spreadsheet formulas are defused", () => {
  expect(csvField(null)).toBe("")
  expect(csvField(1250)).toBe("1250")
  expect(csvField("Peak Milk, 400g")).toBe('"Peak Milk, 400g"')
  expect(csvField('Say "hi"')).toBe('"Say ""hi"""')
  expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)")
  expect(csvField("-5")).toBe("'-5")
  expect(toCsv(["a", "b"], [[1, null]])).toBe("a,b\r\n1,\r\n")
})

test("the price export is scoped to the business and reports major units", async () => {
  const reads: unknown[] = []
  const db = {
    shoppingPrice: {
      findMany: async (input: unknown) => {
        reads.push(input)
        return [
          {
            priceMinor: 125050,
            currencyCode: "NGN",
            source: "RECEIPT",
            observedAt: new Date("2026-12-07T10:00:00Z"),
            tripId: "trip",
            mall: { id: "mall", name: "Shoprite Lekki" },
            product: { id: "product", barcode: "5000112637922", name: "Milo" },
          },
        ]
      },
    },
  }
  const csv = await exportShoppingPricesCsv(db as never, {
    tenantId: "tenant",
    mallId: "mall",
  })
  expect(reads[0]).toMatchObject({
    where: { tenantId: "tenant", mallId: "mall" },
  })
  expect(csv.split("\r\n")[1]).toBe(
    "2026-12-07T10:00:00.000Z,mall,Shoprite Lekki,product,5000112637922,Milo,1250.50,125050,NGN,RECEIPT,trip",
  )
})
