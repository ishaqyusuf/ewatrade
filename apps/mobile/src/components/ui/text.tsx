import { lagoonTextStyle } from "@/lib/design-foundation"
import { cn } from "@/lib/utils"
import * as Slot from "@rn-primitives/slot"
import { type VariantProps, cva } from "class-variance-authority"
import { styled } from "nativewind"
import * as React from "react"
import { Platform, Text as RNText, type Role, StyleSheet } from "react-native"

const textVariants = cva(
  cn(
    "text-base text-foreground",
    Platform.select({
      web: "select-text",
    }),
  ),
  {
    variants: {
      color: {
        default: "text-foreground",
        secondary: "text-muted-foreground",
      },
      variant: {
        default: "",
        h1: cn(
          "text-center text-[48px] leading-[52px] font-bold",
          Platform.select({ web: "scroll-m-20 text-balance" }),
        ),
        h2: cn(
          "border-b border-border pb-2 text-[30px] leading-[36px] font-bold",
          Platform.select({ web: "scroll-m-20 first:mt-0" }),
        ),
        h3: cn(
          "text-[21px] leading-[26px] font-bold",
          Platform.select({ web: "scroll-m-20" }),
        ),
        h4: cn(
          "text-[21px] leading-[26px] font-semibold",
          Platform.select({ web: "scroll-m-20" }),
        ),
        p: "mt-3 leading-7 sm:mt-6",
        blockquote: "mt-4 border-l-2 pl-3 italic sm:mt-6 sm:pl-6",
        code: cn(
          "relative rounded bg-muted px-[0.3rem] py-[0.2rem] font-mono text-sm font-semibold",
        ),
        lead: "text-xl text-muted-foreground",
        large: "text-lg font-semibold",
        small: "text-sm",
        muted: "text-sm text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
      color: "default",
    },
  },
)

type TextVariantProps = VariantProps<typeof textVariants>

type TextVariant = NonNullable<TextVariantProps["variant"]>

const ROLE: Partial<Record<TextVariant, Role>> = {
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  blockquote: Platform.select({ web: "blockquote" as Role }),
  code: Platform.select({ web: "code" as Role }),
}

const ARIA_LEVEL: Partial<Record<TextVariant, string>> = {
  h1: "1",
  h2: "2",
  h3: "3",
  h4: "4",
}

const TextClassContext = React.createContext<string | undefined>(undefined)

type NativeTextProps = React.ComponentPropsWithRef<typeof RNText> & {
  asChild?: boolean
}

// Resolve NativeWind and inline styles together before choosing a static face.
// Android would otherwise synthesize a second weight over the bundled font.
const LagoonText = styled(
  function LagoonText({ asChild, style, ref, ...props }: NativeTextProps) {
    const resolved = StyleSheet.flatten(style)
    const face = lagoonTextStyle(resolved?.fontSize, resolved?.fontWeight)
    const textStyle = resolved?.fontFamily
      ? style
      : [
          style,
          {
            fontFamily: face.fontFamily,
            fontWeight: "normal" as const,
            letterSpacing: resolved?.letterSpacing ?? face.letterSpacing,
          },
        ]
    if (asChild) return <Slot.Text {...props} style={textStyle} />
    return <RNText ref={ref} {...props} style={textStyle} />
  },
  { className: "style" },
)

function Text({
  className,
  asChild = false,
  variant = "default",
  color,
  ref,
  ...props
}: React.ComponentProps<typeof RNText> &
  TextVariantProps &
  React.RefAttributes<RNText> & {
    asChild?: boolean
  }) {
  const textClass = React.useContext(TextClassContext)

  const textProps = {
    "aria-level": variant ? ARIA_LEVEL[variant] : undefined,
    className: cn(textVariants({ variant, color }), textClass, className),
    role: variant ? ROLE[variant] : undefined,
    ...props,
  }

  if (Platform.OS !== "web") {
    return <LagoonText ref={ref} asChild={asChild} {...textProps} />
  }

  if (asChild) {
    return <Slot.Text {...textProps} />
  }

  return <RNText ref={ref} {...textProps} />
}

export { Text, TextClassContext }
