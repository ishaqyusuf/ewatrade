"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@ewatrade/ui"
import { type ReactNode, useId } from "react"

/** Read-only FAQ in the shared Accordion; empty authored questions are skipped. */
export function ServiceConciergeFaq({
  heading,
  entries,
}: {
  heading: ReactNode
  entries: { id: string; question: string; answer: string }[]
}) {
  const headingId = useId()
  const shown = entries.filter((entry) => entry.question.trim())
  if (!shown.length) return null
  return (
    <section className="sc-faq" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      <Accordion>
        {shown.map((entry) => (
          <AccordionItem key={entry.id} value={entry.id}>
            <AccordionTrigger>{entry.question}</AccordionTrigger>
            <AccordionContent>
              <p>{entry.answer}</p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
