import { Badge, cn } from "@ewatrade/ui"
import type { PreorderItem, Tone } from "./preorder-format"

const toneClass: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground",
  ok: "bg-success text-success-foreground",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  info: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  bad: "bg-red-500/12 text-red-700 dark:text-red-300",
}

export function ToneBadge({ value }: { value: [string, Tone] }) {
  return (
    <Badge
      className={cn("shrink-0 rounded-full border-0", toneClass[value[1]])}
    >
      {value[0]}
    </Badge>
  )
}

export const STAGES = [
  ["IN_PRODUCTION", "In production"],
  ["SHIPPED", "Shipped"],
  ["ARRIVED", "Arrived"],
] as const
export type Stage = (typeof STAGES)[number][0]

export function itemLabel(
  item: Pick<PreorderItem, "itemName" | "optionName">,
): string {
  const name = item.itemName ?? item.optionName ?? "Preorder item"
  return item.optionName && item.optionName !== name
    ? `${name} · ${item.optionName}`
    : name
}
