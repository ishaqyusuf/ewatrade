/**
 * Text for the native Share sheet on a Catalog item. A public product link is
 * added only when the API says the product is currently public for this exact
 * Store; otherwise the business still shares the name and prices.
 */
export type CatalogItemShareRead =
  | { status: "available"; url: string; title: string; storeId: string }
  | { status: "unavailable"; reason: string }

export function catalogItemShareMessage(input: {
  name: string
  prices: string[]
  /** Without a known Store there is no link: it could belong to another Store. */
  storeId?: string
  read?: CatalogItemShareRead | null
}) {
  const link =
    input.read?.status === "available" &&
    input.storeId !== undefined &&
    input.read.storeId === input.storeId &&
    /^https:\/\//.test(input.read.url)
      ? input.read.url
      : null
  const lines = [input.name, ...input.prices]
  if (link) lines.push("", link)
  return { message: lines.join("\n"), url: link }
}
