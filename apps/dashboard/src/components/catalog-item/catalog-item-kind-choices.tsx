"use client"

import {
  ArrowRight01Icon,
  Package01Icon,
  ToolsIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { SimpleCatalogItemKind } from "./form-context"

export const catalogItemKinds = [
  {
    kind: "product",
    title: "Goods",
    description: "Products and stock",
    icon: Package01Icon,
  },
  {
    kind: "service",
    title: "Service",
    description: "Fixed price or quote",
    icon: ToolsIcon,
  },
] as const

export function CatalogItemKindLabel({
  kind,
}: { kind: SimpleCatalogItemKind }) {
  const choice =
    catalogItemKinds.find((item) => item.kind === kind) ?? catalogItemKinds[0]
  return (
    <>
      <HugeiconsIcon
        icon={choice.icon}
        aria-hidden="true"
        className="size-5 shrink-0 text-muted-foreground"
      />
      <span className="grid flex-1 gap-0.5 text-left">
        <span className="text-[15px] font-bold">{choice.title}</span>
        <span className="text-[13px] font-medium text-muted-foreground">
          {choice.description}
        </span>
      </span>
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </>
  )
}

export function CatalogItemKindChoices({
  onSelect,
}: { onSelect: (kind: SimpleCatalogItemKind) => void }) {
  return (
    <div className="grid divide-y divide-border">
      {catalogItemKinds.map(({ kind }) => (
        <button
          key={kind}
          type="button"
          className="flex items-center gap-3 py-4 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSelect(kind)}
        >
          <CatalogItemKindLabel kind={kind} />
        </button>
      ))}
    </div>
  )
}
