import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import {
  GOLDEN_FIXTURE_NAMES,
  type GoldenFixture,
  goldenFixture,
  withGoldenTheme,
} from "./golden-fixtures"
import { defaultComposition, getTemplateManifest } from "./registry"
import { StorefrontTemplate } from "./render"

/** The flagship: every change to it must hold across the golden businesses. */
const FLAGSHIP = { key: "catalog-v4", version: "2.0.0" }
const manifest = getTemplateManifest({ template: FLAGSHIP }, "new-use")

function render(fixture: GoldenFixture, pageKey: string) {
  return renderToStaticMarkup(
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
      customerChatOrigin=""
      pageKey={pageKey}
    />,
  )
}

/** Visible text, roughly as a customer reads it. */
function text(html: string) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
}

describe.each(GOLDEN_FIXTURE_NAMES)("golden business %s", (name) => {
  const fixture = goldenFixture(name)
  const pages = manifest.pages.map((page) => page.key)

  test.each(pages)("%s page renders clean customer text", (pageKey) => {
    const html = render(fixture, pageKey)
    const visible = text(html)
    expect(visible).toContain(fixture.resources.business.name)
    for (const leak of ["undefined", "NaN", "[object Object]", " null "])
      expect(visible).not.toContain(leak)
    // A possessive on a name ending in "s" reads badly ("Ada Fabrics's").
    expect(visible).not.toMatch(/s's\b/)
  })

  test("home lists every item on the page", () => {
    const visible = text(render(fixture, "home"))
    for (const item of fixture.resources.catalog.items)
      expect(visible).toContain(item.name)
    if (fixture.resources.catalog.nextCursor)
      expect(visible).toContain("Show more")
  })
})

describe("golden rules", () => {
  test("a zero price reads Free, never ₦0", () => {
    const visible = text(render(goldenFixture("stock-and-variants"), "home"))
    expect(visible).toContain("Gift wrapping Free")
    expect(visible).not.toContain("₦0")
  })

  test("an empty shop says so without a broken possessive", () => {
    // Store-shape 02: the hero's card says it, with the WhatsApp ask when allowed.
    const visible = text(render(goldenFixture("empty-catalog"), "home"))
    expect(visible).toContain("First products are on the way")
    expect(visible).toContain("Message us to hear what's coming and when.")
    expect(visible).not.toContain("Search")
    const quiet = goldenFixture("empty-catalog")
    const offline = text(
      render(
        {
          ...quiet,
          capabilities: {
            ...quiet.capabilities,
            whatsappEnquiry: { available: false, reason: "Off." },
          },
        },
        "home",
      ),
    )
    expect(offline).toContain(
      "Check back soon for new pieces from Ada Fabrics.",
    )
  })

  test("small shops get no search, filters or sort; big ones do", () => {
    // Shopfront v3 makes discovery available from seven items, initially collapsed.
    for (const name of [
      "single-item",
      "free-plan-limit",
      "services-only",
    ] as const) {
      const home = render(goldenFixture(name), "home")
      expect(home).not.toContain('aria-label="Search and filters"')
      expect(home).not.toContain('aria-label="Sort"')
    }
    for (const name of [
      "light-brand",
      "no-photos",
      "mixed-catalog",
      "large-catalog",
    ] as const) {
      const home = render(goldenFixture(name), "home")
      expect(home).toContain(
        'aria-label="Search and filters" aria-expanded="false"',
      )
      expect(home).toContain('aria-label="Sort"')
      expect(text(home)).toContain("Default order")
    }
  })

  test("a small services-only business books from the hero, with no stock filter", () => {
    const visible = text(render(goldenFixture("services-only"), "home"))
    expect(visible).toContain("Book a service")
    expect(visible).toContain("How requests work")
    expect(visible).not.toContain("Products & services")
    expect(visible).not.toContain("Out of stock")
    expect(visible).toContain("Ask for price")
  })

  test("About shows the business's own story and no template filler", () => {
    const visible = text(render(goldenFixture("long-names"), "about"))
    expect(visible).toContain("Our story")
    expect(visible).toContain("Ẹ kú àbọ̀!")
    expect(visible).not.toContain("How do I request a service?")
    const empty = text(
      render(
        {
          ...goldenFixture("empty-catalog"),
          resources: {
            ...goldenFixture("empty-catalog").resources,
            business: { name: "Ada Fabrics", slug: "ada", description: null },
          },
        },
        "about",
      ),
    )
    expect(empty).not.toContain("Our story")
  })

  test("About never shows the template's generic rotating phrases", () => {
    for (const name of GOLDEN_FIXTURE_NAMES) {
      const fixture = goldenFixture(name)
      const visible = text(render(fixture, "about"))
      for (const filler of [
        "everyday needs",
        "something special",
        "your next idea",
      ])
        expect(visible).not.toContain(filler)
      const categories = fixture.resources.catalog.categories
      if (categories.length >= 2)
        expect(visible).toContain(`Here for ${categories[0]?.name}`)
      else expect(visible).toContain(`About ${fixture.resources.business.name}`)
    }
  })

  test("the heading names the one kind listed even without host counts", () => {
    // Eight items: a Small store, so the grid and its heading stay.
    const base = goldenFixture("light-brand")
    const { offeringCounts: _counts, ...catalog } = base.resources.catalog
    const visible = text(
      render({ ...base, resources: { ...base.resources, catalog } }, "home"),
    )
    expect(visible).not.toContain("Products & services")
    expect(visible).toContain("Products")
  })

  test("the Free plan limit is explained", () => {
    expect(text(render(goldenFixture("free-plan-limit"), "home"))).toContain(
      "A selection of this shop’s items is shown.",
    )
  })

  test("long unbroken names and diacritics survive escaping", () => {
    const visible = text(render(goldenFixture("long-names"), "home"))
    expect(visible).toContain(
      "Supercalifragilisticexpialidociouslylongunbrokenproductname",
    )
    expect(visible).toContain("Àdìrẹ Ẹlẹ́kọ indigo wrapper (two yards)")
  })
})
