import { expect, test } from "bun:test"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import { renderToStaticMarkup } from "react-dom/server"
import {
  type GoldenFixtureName,
  goldenFixture,
  withGoldenTheme,
} from "../golden-fixtures"
import { defaultComposition, getTemplateManifest } from "../registry"
import { StorefrontTemplate } from "../render"
import { shopfrontFacts } from "./shopfront"

function snapshot(
  name: GoldenFixtureName,
  template = { key: "catalog-v4", version: "2.0.0" },
  patch: (value: StorefrontClientSnapshot) => StorefrontClientSnapshot = (
    value,
  ) => value,
): StorefrontClientSnapshot {
  const fixture = goldenFixture(name)
  const manifest = getTemplateManifest({ template }, "render")
  return patch({
    mode: "live",
    locale: "en-NG",
    currencyCode: "NGN",
    composition: withGoldenTheme(defaultComposition(manifest), fixture),
    resources: fixture.resources,
    capabilities: fixture.capabilities,
  })
}
const render = (value: StorefrontClientSnapshot, pageKey = "home") =>
  renderToStaticMarkup(
    <StorefrontTemplate
      snapshot={value}
      domain="ada.ewatrade-storefront.localhost"
      customerChatOrigin=""
      pageKey={pageKey}
    />,
  )

test("facts come from the loaded store: fulfilment, counts and ordering steps", () => {
  const mixed = shopfrontFacts(snapshot("mixed-catalog"))
  expect(mixed.countLabel).toBe("40 products")
  expect(mixed.fulfilmentLabel).toBe("Pickup & delivery")
  expect(mixed.steps.map((step) => step.title)).toEqual([
    "Browse the products",
    "Message us on WhatsApp",
    "Pickup & delivery",
  ])
  // A laundry with no product commerce: no fulfilment claim, services wording.
  const laundry = shopfrontFacts(snapshot("services-only"))
  expect(laundry.countLabel).toBe("5 services")
  expect(laundry.fulfilmentLabel).toBeNull()
  expect(laundry.browseLabel).toBe("See services")
  expect(laundry.steps.map((step) => step.title)).toEqual([
    "Choose a service",
    "Message us on WhatsApp",
  ])
  // A free-plan cap hides items, so no total is claimed.
  expect(shopfrontFacts(snapshot("free-plan-limit")).countLabel).toBeNull()
  // No channel and no fulfilment: one step is not a "how it works".
  const quiet = shopfrontFacts(
    snapshot("services-only", undefined, (value) => ({
      ...value,
      capabilities: {
        ...value.capabilities,
        whatsappEnquiry: { available: false, reason: "Off." },
        serviceRequest: { available: false, reason: "Off." },
      },
    })),
  )
  expect(quiet.steps).toEqual([])
})

test("Catalog renders the shopfront with counted chips and service requests", () => {
  const home = render(snapshot("mixed-catalog"))
  expect(home).toContain("cv-shopfront")
  expect(home).toContain("--cv-on-accent:#ffffff")
  expect(home).toContain("Browse products")
  expect(home).toMatch(/Fabrics<span>10<\/span>/)
  expect(home).toContain('class="cv-filter"')
  expect(home).toContain('aria-label="Enquire on WhatsApp"')
  const services = render(snapshot("services-only"))
  expect(services).toContain('aria-label="Request Wash and fold (per bag)"')
  // The description mentions pickup; only the commerce flags make a chip.
  expect(services).not.toContain("Pickup</li>")
  expect(services).not.toContain("Pickup &amp; delivery ·")
  const about = render(snapshot("mixed-catalog"), "about")
  expect(about).toContain("How ordering works")
  expect(about).toContain("Message us on WhatsApp")
})

test("no WhatsApp action when enquiries are not allowed", () => {
  const html = render(
    snapshot("mixed-catalog", undefined, (value) => ({
      ...value,
      capabilities: {
        ...value.capabilities,
        whatsappEnquiry: { available: false, reason: "Off." },
      },
    })),
  )
  expect(html).not.toContain("wa.me")
  expect(html).not.toContain("Enquire on WhatsApp")
})

test("an empty catalog is a tinted card without counts", () => {
  const html = render(snapshot("empty-catalog"))
  expect(html).toContain('class="cv-empty"')
  expect(html).toContain("Ask what&#x27;s coming")
  expect(html).not.toContain("Browse products")
  expect(html).not.toContain("0 products")
})

test("other canvas templates keep their own design", () => {
  for (const key of ["retail-editorial", "service-desk"]) {
    const html = render(snapshot("mixed-catalog", { key, version: "2.0.0" }))
    expect(html).not.toContain("cv-shopfront")
    expect(html).not.toContain("--cv-on-accent")
  }
})

test("About, which loads no catalog, never claims the shop is empty", () => {
  const base = snapshot("mixed-catalog")
  const { offeringCounts: _counts, ...catalog } = base.resources.catalog
  const about = shopfrontFacts({
    ...base,
    resources: { ...base.resources, catalog: { ...catalog, items: [] } },
  })
  expect(about.steps[0]?.text).toBe("See what is available and what it costs.")
  const empty = shopfrontFacts(snapshot("empty-catalog"))
  expect(empty.steps[0]?.text ?? "").not.toContain("See what is available")
})
