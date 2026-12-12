"use client"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
} from "@ewatrade/ui"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"
import type { ComponentProps } from "react"
import { createPortal } from "react-dom"
import { usePageFabSlot } from "./fab-slot"
import { usePhoneActionHost } from "./phone-action-host"

export function PageFab({
  label,
  icon = Add01Icon,
  className,
  ...props
}: { label: string; icon?: IconSvgElement } & ComponentProps<"button">) {
  usePageFabSlot("stack")
  const host = usePhoneActionHost()
  if (!host) return null
  return createPortal(
    <Button
      type="button"
      size="icon"
      aria-label={label}
      title={label}
      className={cn("size-10 rounded-full", className)}
      {...props}
    >
      <HugeiconsIcon icon={icon} className="size-5" />
    </Button>,
    host,
  )
}

export type PageFabAction = {
  label: string
  icon: IconSvgElement
  onSelect: () => void
}

export function PageFabMenu({
  label,
  actions,
}: { label: string; actions: PageFabAction[] }) {
  usePageFabSlot("replace")
  const host = usePhoneActionHost()
  if (!host) return null
  return createPortal(
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            size="icon"
            aria-label={label}
            title={label}
            className="size-10 rounded-full"
          />
        }
      >
        <HugeiconsIcon icon={Add01Icon} className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        appearance="dashboard"
        align="end"
        sideOffset={8}
        className="w-52"
      >
        {actions.map((action) => (
          <DropdownMenuItem key={action.label} onClick={action.onSelect}>
            <HugeiconsIcon icon={action.icon} className="size-5" />
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>,
    host,
  )
}
