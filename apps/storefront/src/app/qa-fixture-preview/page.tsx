import {
  GOLDEN_FIXTURE_NAMES,
  type GoldenFixtureName,
  defaultComposition,
  getTemplateManifest,
  goldenFixture,
  withGoldenTheme,
} from "@ewatrade/storefront-templates"
import { StorefrontTemplate } from "@ewatrade/storefront-templates/render"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import "@ewatrade/storefront-templates/styles.css"

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Golden storefront fixture",
  robots: { index: false, follow: false },
}

type Props = {
  searchParams: Promise<{
    fixture?: string
    page?: string
    template?: string
    version?: string
  }>
}

/**
 * Local only: `next dev`, or a production build started with
 * `STOREFRONT_QA_FIXTURES=1` so the performance budget measures real bundles
 * (`scripts/storefront-perf-budget.mjs`). Always APP_ENV=local, never deployed.
 */
function qaFixturesAllowed() {
  if (process.env.APP_ENV !== "local") return false
  return (
    process.env.NODE_ENV === "development" ||
    process.env.STOREFRONT_QA_FIXTURES === "1"
  )
}

/**
 * Local development only: renders a synthetic golden business through the
 * real template renderer, with no database, tenant or network reads. The
 * screenshot matrix (`scripts/storefront-golden-screenshots.mjs`) drives it.
 */
export default async function QaFixturePreview({ searchParams }: Props) {
  if (!qaFixturesAllowed()) notFound()
  const params = await searchParams
  const name = params.fixture as GoldenFixtureName
  if (!GOLDEN_FIXTURE_NAMES.includes(name)) notFound()
  let manifest: ReturnType<typeof getTemplateManifest>
  try {
    manifest = getTemplateManifest(
      {
        template: {
          key: params.template ?? "catalog-v4",
          version: params.version ?? "2.0.0",
        },
      },
      "render",
    )
  } catch {
    notFound()
  }
  const pageKey = manifest.pages.some((page) => page.key === params.page)
    ? (params.page as string)
    : "home"
  const fixture = goldenFixture(name)
  return (
    <StorefrontTemplate
      snapshot={{
        mode: "live",
        locale: "en-NG",
        currencyCode: "NGN",
        composition: withGoldenTheme(defaultComposition(manifest), fixture),
        resources: fixture.resources,
        capabilities: fixture.capabilities,
      }}
      domain="ada.ewatrade-storefront.localhost"
      customerChatOrigin="https://chat.invalid"
      pageKey={pageKey}
    />
  )
}
