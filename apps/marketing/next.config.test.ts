import { expect, test } from "bun:test"
import config from "./next.config"

test("domain lookup and signup recheck precede Marketing's tRPC catch-all", async () => {
  const routes = await config.rewrites?.()
  if (!routes || Array.isArray(routes))
    throw Error("Missing early domain rewrites")
  const api = (
    process.env.API_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    "http://localhost:3095"
  ).replace(/\/$/, "")
  expect(routes.beforeFiles).toEqual(
    ["domainSearch.search", "domainIntent.create"].map((name) => ({
      source: `/api/trpc/${name}`,
      destination: `${api}/api/trpc/${name}`,
    })),
  )
  expect(routes.afterFiles).toContainEqual({
    source: "/api/catalog/public/stores/:storeId/photos/:assetId",
    destination: `${api}/api/catalog/public/stores/:storeId/photos/:assetId`,
  })
})
