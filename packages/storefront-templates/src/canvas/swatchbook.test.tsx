import { expect, test } from "bun:test"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import { renderToStaticMarkup } from "react-dom/server"
import { type GoldenFixtureName, goldenFixture } from "../golden-fixtures"
import { defaultComposition, getTemplateManifest } from "../registry"
import { StorefrontTemplate } from "../render"
import { isSwatchbook } from "./swatchbook"

const template = { key: "service-desk", version: "2.0.0" }

function snapshot(
  name: GoldenFixtureName = "services-only",
): StorefrontClientSnapshot {
  const { resources, capabilities } = goldenFixture(name)
  return {
    mode: "live",
    locale: "en-NG",
    currencyCode: "NGN",
    composition: defaultComposition(
      getTemplateManifest({ template }, "render"),
    ),
    resources,
    capabilities,
  }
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

test("Swatchbook keeps the directory and labelled shadcn controls in the initial HTML", () => {
  const html = render(snapshot())
  expect(html).toContain("cv-swatchbook")
  expect(html).toContain("sw-fan")
  expect(html.match(/class="[^"]*\bsw-row\b/g)).toHaveLength(5)
  expect(html).toContain('aria-label="Search services"')
  expect(html).toContain('aria-label="Service option"')
  expect(html).toContain('data-slot="select-trigger"')
  expect(html).not.toContain("<select")
  expect(html).toContain('href="/?item=service-2"')
  expect(html).toContain("Continue to request")
  expect(html).toContain("Ask on WhatsApp")
  expect(html).toContain("A request does not confirm")
  expect(html).toContain("₦4,500")
  expect(html).not.toContain("Forma Press")
})

test("a service deep link wins over the first row, including an unlisted price", () => {
  const value = snapshot()
  const catalog = value.resources.catalog
  const last = catalog.items.at(-1)
  if (!last) throw new Error("Expected an unpriced service")
  const html = render({
    ...value,
    resources: {
      ...value.resources,
      catalog: { ...catalog, highlightedItem: last },
    },
  })
  const panel = html.split("<aside")[1]
  expect(panel).toContain(last.name)
  expect(panel).toContain("Price not listed")
  expect(panel).not.toContain("₦4,500")
})

test("requests require an eligible offering and contact capabilities", () => {
  const value = snapshot()
  const resources = {
    ...value.resources,
    contact: { ...value.resources.contact, serviceRequestEntry: null },
  }
  const noRequest = render({ ...value, resources })
  expect(noRequest).not.toContain("Continue to request")
  expect(noRequest).toContain("Ask on WhatsApp")
  const off = { available: false, reason: "Off." }
  const disabled = render({
    ...value,
    capabilities: {
      ...value.capabilities,
      serviceRequest: off,
      whatsappEnquiry: off,
    },
  })
  expect(disabled).not.toContain("Continue to request")
  expect(disabled).not.toContain("WhatsApp")
  expect(disabled).toContain("Online requests are unavailable")
})

test("products, empty stores, About and other section sources stay out of the request panel", () => {
  for (const name of ["empty-catalog", "single-item"] as const) {
    const html = render(snapshot(name))
    expect(html).toContain("No services listed yet")
    expect(html).not.toContain("<aside")
    expect(html).not.toContain("Continue to request")
  }
  const about = render(snapshot(), "about")
  expect(about).toContain("Our story")
  expect(about).not.toContain("sw-directory")
  expect(isSwatchbook({ ...template, version: "1.0.0" })).toBe(false)
  expect(isSwatchbook(template, "retail-editorial")).toBe(false)
})
