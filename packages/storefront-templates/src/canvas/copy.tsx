"use client"

import { useRef } from "react"
import type { SectionInstance } from "../../../storefront-contracts/src/manifest"
import { portableSection } from "./catalog"

export type CanvasEditing = {
  selectedId?: string
  onSelect: (id: string) => void
  onFieldChange: (id: string, key: string, value: string) => boolean
  onPhrases: (id: string, anchor: HTMLElement) => void
}

export function Copy({
  section,
  field,
  fallback = "",
  editing,
  multiline = false,
}: {
  section: SectionInstance
  field: string
  fallback?: string
  editing?: CanvasEditing
  multiline?: boolean
}) {
  const definition = portableSection(section.type)?.fields.find(
    (entry) => entry.key === field,
  )
  const value = String(section.settings[field] || fallback)
  const original = useRef(value)
  const cancel = useRef(false)
  if (!editing) return <>{value}</>
  return (
    <span
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      // biome-ignore lint/a11y/useSemanticElements: In-place preview copy must preserve the rendered template typography.
      role="textbox"
      aria-label={definition?.label ?? field}
      aria-multiline={multiline}
      tabIndex={0}
      className="cv-editable"
      onClick={(event) => event.stopPropagation()}
      onFocus={() => {
        original.current = value
        cancel.current = false
        editing.onSelect(section.id)
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          cancel.current = true
          event.currentTarget.textContent = original.current
          event.currentTarget.blur()
        }
        if (
          event.key === "Enter" &&
          (!multiline || event.metaKey || event.ctrlKey)
        ) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onBlur={(event) => {
        const next = event.currentTarget.textContent ?? ""
        if (
          !cancel.current &&
          next !== original.current &&
          editing.onFieldChange(section.id, field, next) === false
        )
          event.currentTarget.textContent = original.current
      }}
    >
      {value}
    </span>
  )
}
