"use client"

import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { type VariantProps, cva } from "class-variance-authority"
import { isValidElement } from "react"

import { cn } from "../lib/utils"

const baseButtonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--ui-radius-control,0px)] border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:bg-transparent dark:hover:bg-input/30",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-[var(--ui-control-h,calc(var(--spacing)*9))] gap-1.5 px-[var(--ui-control-px,calc(var(--spacing)*3))] has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-[var(--ui-control-h-xs,calc(var(--spacing)*6))] gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[var(--ui-control-h-sm,calc(var(--spacing)*8))] gap-1 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        lg: "h-[var(--ui-control-h-lg,calc(var(--spacing)*10))] gap-1.5 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-[var(--ui-control-h,calc(var(--spacing)*9))]",
        "icon-xs":
          "size-[var(--ui-control-h-xs,calc(var(--spacing)*6))] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-[var(--ui-control-h-sm,calc(var(--spacing)*8))]",
        "icon-lg": "size-[var(--ui-control-h-lg,calc(var(--spacing)*10))]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

type ButtonVariantProps = VariantProps<typeof baseButtonVariants>

/**
 * Button classes for non-Button elements (links, anchors). Merged with `cn`
 * so a variant's border colour beats the base `border-transparent`.
 */
function buttonVariants(props?: Parameters<typeof baseButtonVariants>[0]) {
  return cn(baseButtonVariants(props))
}

function Button({
  className,
  variant = "default",
  size = "default",
  nativeButton,
  render,
  ...props
}: ButtonPrimitive.Props & ButtonVariantProps) {
  const renderedElementIsNativeButton =
    isValidElement(render) && render.type === "button"

  return (
    <ButtonPrimitive
      data-slot="button"
      className={buttonVariants({ variant, size, className })}
      nativeButton={
        nativeButton ??
        (render && !renderedElementIsNativeButton ? false : undefined)
      }
      render={render}
      {...props}
    />
  )
}

export { Button, buttonVariants }
