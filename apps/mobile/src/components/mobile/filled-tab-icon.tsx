import type { IconKeys } from "@/components/ui/icon"
import {
  Analytics01Icon,
  House,
  LayoutDashboard,
  ReceiptTextIcon,
  Wrench,
} from "@hugeicons/core-free-icons"
import Svg, { Circle, Path, Rect } from "react-native-svg"

type HugeiconData = typeof House

/**
 * Fill mode for the active dock tab uses the same
 * Hugeicon as the outline, with its body filled solid and its inner details
 * redrawn in the dock surface colour so they read as cut-outs. The free
 * Hugeicons set ships no solid style, so each tab icon names its body shapes.
 */
const FILLED_TAB_ICONS: Partial<
  Record<IconKeys, { icon: HugeiconData; body: readonly number[] }>
> = {
  House: { body: [0], icon: House },
  ReceiptText: { body: [0], icon: ReceiptTextIcon },
  Wrench: { body: [0, 1], icon: Wrench },
  home: { body: [0, 1, 2, 3], icon: LayoutDashboard },
  LayoutDashboard: { body: [0, 1, 2, 3], icon: LayoutDashboard },
  analytics: { body: [3], icon: Analytics01Icon },
}

export function hasFilledTabIcon(name: IconKeys) {
  return name === "Warehouse" || name === "more" || name in FILLED_TAB_ICONS
}

export function FilledTabIcon({
  color,
  cutoutColor,
  name,
  active = true,
  size = 25,
  strokeWidth = 1.8,
}: {
  color: string
  cutoutColor: string
  name: IconKeys
  active?: boolean
  size?: number
  strokeWidth?: number
}) {
  if (name === "Warehouse" || name === "more") {
    return (
      <Svg
        height={size}
        width={size}
        viewBox="0 0 24 24"
        stroke={color}
        strokeWidth={1.65}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill={active ? color : "none"}
      >
        {name === "Warehouse" ? (
          <>
            <Path d="M2 7 12 1 22 7 12 13Z" />
            <Path d="m2 12 10 6 10-6M2 17l10 6 10-6" fill="none" />
          </>
        ) : (
          <>
            <Circle cx={12} cy={12} r={10} />
            {[7.5, 12, 16.5].map((cx) => (
              <Circle
                key={cx}
                cx={cx}
                cy={12}
                r={1.2}
                stroke="none"
                fill={active ? cutoutColor : color}
              />
            ))}
          </>
        )}
      </Svg>
    )
  }
  const spec = FILLED_TAB_ICONS[name]
  if (!spec) return null
  const elements = spec.icon.map((element, index) => ({
    element,
    index,
    isBody: spec.body.includes(index),
  }))
  // Bodies first, so the cut-outs always draw on top of the fill.
  const ordered = [
    ...elements.filter(({ isBody }) => isBody),
    ...elements.filter(({ isBody }) => !isBody),
  ]

  return (
    <Svg height={size} viewBox="0 0 24 24" width={size}>
      {ordered.map(({ element: [type, attrs], index, isBody }) => {
        const paint = {
          fill: isBody ? color : "none",
          stroke: isBody ? color : cutoutColor,
          strokeLinecap: "round" as const,
          strokeLinejoin: "round" as const,
          strokeWidth,
        }
        if (type === "path")
          return <Path d={String(attrs.d)} key={index} {...paint} />
        if (type === "circle")
          return (
            <Circle
              cx={attrs.cx}
              cy={attrs.cy}
              key={index}
              r={attrs.r}
              {...paint}
            />
          )
        if (type === "rect")
          return (
            <Rect
              height={attrs.height}
              key={index}
              rx={attrs.rx}
              width={attrs.width}
              x={attrs.x}
              y={attrs.y}
              {...paint}
            />
          )
        return null
      })}
    </Svg>
  )
}
