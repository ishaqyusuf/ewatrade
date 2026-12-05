import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { StorefrontBrandMark } from "./brand-mark"

const logo = (layout: "mark" | "wordmark") => ({
  id: "bl0123456789abcdef",
  layout,
  width: layout === "wordmark" ? 900 : 512,
  height: layout === "wordmark" ? 300 : 512,
  src: "/api/brand/logos/bl0123456789abcdef/logo.png",
  markSrc: "/api/brand/logos/bl0123456789abcdef/mark-192.png",
  appleTouchIconSrc: "/api/brand/logos/bl0123456789abcdef/apple-touch-icon.png",
  faviconSrc: "/api/brand/logos/bl0123456789abcdef/favicon-32.png",
  faviconIcoSrc: "/api/brand/logos/bl0123456789abcdef/favicon.ico",
})

const render = (node: React.ReactElement) => renderToStaticMarkup(node)

test("without a logo the template keeps its initials tile and name", () => {
  const html = render(
    <StorefrontBrandMark name="Jawdah Farms" markClassName="sf-mark">
      <b>Jawdah Farms</b>
    </StorefrontBrandMark>,
  )
  expect(html).toContain('<span class="sf-mark" aria-hidden="true">JF</span>')
  expect(html).toContain("<b>Jawdah Farms</b>")
  expect(html).not.toContain("<img")
})

test("a square logo fills the mark slot and the name stays", () => {
  const html = render(
    <StorefrontBrandMark
      name="Jawdah Farms"
      logo={logo("mark")}
      markClassName="sf-mark"
    >
      <b>Jawdah Farms</b>
    </StorefrontBrandMark>,
  )
  expect(html).toContain('class="sf-mark"')
  expect(html).toContain("mark-192.png")
  expect(html).toContain("<b>Jawdah Farms</b>")
})

test("a wide logo replaces the name, which becomes its alt text", () => {
  const html = render(
    <StorefrontBrandMark name="Jawdah Farms" logo={logo("wordmark")}>
      <b>Jawdah Farms</b>
    </StorefrontBrandMark>,
  )
  expect(html).toContain('alt="Jawdah Farms"')
  expect(html).toContain("logo.png")
  expect(html).not.toContain("<b>")
})
