"use client"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@ewatrade/ui"
import { ViewIcon, ViewOffSlashIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

/**
 * A provider key field: hidden by default with show/hide, never autofilled,
 * spell-checked or stored. ControlField passes id and aria props through.
 */
export function SecretInput({
  id,
  label,
  value,
  placeholder,
  disabled,
  onChange,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: {
  id?: string
  label: string
  value: string
  placeholder?: string
  disabled?: boolean
  onChange: (value: string) => void
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}) {
  const [shown, setShown] = useState(false)
  return (
    <InputGroup appearance="form">
      <InputGroupInput
        id={id}
        type={shown ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        className="font-mono"
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={`${shown ? "Hide" : "Show"} ${label}`}
          aria-pressed={shown}
          disabled={disabled}
          onClick={() => setShown((value) => !value)}
        >
          <HugeiconsIcon
            icon={shown ? ViewOffSlashIcon : ViewIcon}
            aria-hidden="true"
          />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
