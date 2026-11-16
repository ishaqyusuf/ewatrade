"use client"

import { ControlField, SelectControl } from "@ewatrade/ui"

export type ConnectedFinanceAccountOption = {
  id: string
  name: string
  code?: string | null
}

export function ConnectedFinanceAccountSelect({
  label,
  accounts,
  value,
  disabled,
  onChange,
}: {
  label: string
  accounts: readonly ConnectedFinanceAccountOption[]
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <ControlField label={label}>
      <SelectControl
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        options={[
          { value: "", label: "Choose an account" },
          ...accounts.map(({ id, name, code }) => ({
            value: id,
            label: code ? `${code} · ${name}` : name,
          })),
        ]}
      />
    </ControlField>
  )
}
