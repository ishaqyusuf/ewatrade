import { expect, spyOn, test } from "bun:test"
import * as legal from "@ewatrade/utils/legal-approval"
import { LEGAL_DOCUMENTS } from "@ewatrade/utils/legal-documents"
import { renderToStaticMarkup } from "react-dom/server"
import { LegalDocumentPage } from "./legal-document-page"

test("Production renders a pending legal page without draft policy sections", () => {
  const approval = spyOn(legal, "isApprovedLegalPublication").mockReturnValue(
    false,
  )
  const previous = process.env.APP_ENV
  process.env.APP_ENV = "production"
  try {
    const html = renderToStaticMarkup(<LegalDocumentPage documentKey="terms" />)
    expect(html).toContain("Terms of Service")
    expect(html).toContain("has not been published")
    expect(html).not.toContain(LEGAL_DOCUMENTS.terms.sections[0]?.text ?? "")
    expect(html).not.toContain("2026-09-24-draft-1")
  } finally {
    approval.mockRestore()
    if (previous === undefined) Reflect.deleteProperty(process.env, "APP_ENV")
    else process.env.APP_ENV = previous
  }
})

test("published policies render their approved sections and navigation", () => {
  if (!legal.isApprovedLegalPublication()) return
  const html = renderToStaticMarkup(<LegalDocumentPage documentKey="privacy" />)
  const firstSection = LEGAL_DOCUMENTS.privacy.sections[0]
  if (!firstSection) throw new Error("Missing published privacy section")
  expect(html).toContain(firstSection.title)
  expect(html).toContain('aria-current="page"')
})
