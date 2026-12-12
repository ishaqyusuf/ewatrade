import { expect, test } from "bun:test"
import { NuqsTestingAdapter } from "nuqs/adapters/testing"
import { renderToStaticMarkup } from "react-dom/server"
import {
  CatalogItemKindChoices,
  catalogItemKinds,
} from "./catalog-item-kind-choices"

import { OpenCatalogItemSheet } from "./open-catalog-item-sheet"

test("Add item opens an anchored menu before the creation sheet", () => {
  const markup = renderToStaticMarkup(
    <NuqsTestingAdapter>
      <OpenCatalogItemSheet />
    </NuqsTestingAdapter>,
  )
  expect(markup).toContain("Add item")
  expect(markup).toContain('aria-haspopup="menu"')
  expect(markup).not.toContain('aria-haspopup="dialog"')
})

test("the chooser distinguishes stock from service quotes before opening a form", () => {
  expect(catalogItemKinds.map(({ kind }) => kind)).toEqual([
    "product",
    "service",
  ])
  const markup = renderToStaticMarkup(
    <CatalogItemKindChoices onSelect={() => {}} />,
  )
  expect(markup.match(/<button /g)).toHaveLength(2)
  expect(markup).toContain("Products and stock")
  expect(markup).toContain("Fixed price or quote")
})
