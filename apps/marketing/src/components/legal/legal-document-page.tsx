import { PublicPage } from "@/components/marketing/public-page"
import { shouldWithholdDraftLegalContent } from "@/lib/legal-publication-visibility"
import {
  LEGAL_DOCUMENT_EFFECTIVE_DATE,
  isApprovedLegalPublication,
} from "@ewatrade/utils/legal-approval"
import {
  LEGAL_DOCUMENTS,
  LEGAL_DOCUMENT_VERSION,
  type LegalDocumentKey,
} from "@ewatrade/utils/legal-documents"
import type { ReactNode } from "react"

export function LegalDocumentPage({
  documentKey,
  afterSections,
}: { documentKey: LegalDocumentKey; afterSections?: ReactNode }) {
  const document = LEGAL_DOCUMENTS[documentKey]
  const approved = isApprovedLegalPublication()
  const heading = {
    label: documentKey === "support" ? "Support" : "Policies",
    title: document.title,
  }
  if (shouldWithholdDraftLegalContent(approved)) {
    return (
      <PublicPage
        {...heading}
        intro="This document has not been published and is not yet effective."
      />
    )
  }
  return (
    <PublicPage
      {...heading}
      intro={
        <>
          <p>
            Version {LEGAL_DOCUMENT_VERSION}
            {approved && LEGAL_DOCUMENT_EFFECTIVE_DATE
              ? ` · Effective ${LEGAL_DOCUMENT_EFFECTIVE_DATE}`
              : ""}
          </p>
          {!approved && (
            <p className="publication-note">
              This document is not yet effective. Operator details, contacts and
              applicable legal policies must be ready before launch.
            </p>
          )}
        </>
      }
      aside={
        <nav aria-label="Policies and support">
          {Object.entries(LEGAL_DOCUMENTS).map(([key, value]) => (
            <a
              key={key}
              href={`/${key}`}
              aria-current={documentKey === key ? "page" : undefined}
            >
              {value.title}
            </a>
          ))}
        </nav>
      }
    >
      {document.sections.map((section, index) => (
        <section key={section.title} id={`section-${index + 1}`}>
          <h2>{section.title}</h2>
          <p>{section.text}</p>
          {section.contactEmail && (
            <a href={`mailto:${section.contactEmail}`}>
              {section.contactEmail}
            </a>
          )}
        </section>
      ))}
      {afterSections}
    </PublicPage>
  )
}
