import { LAGOON } from "@/lib/brand-theme"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { forwardRef, useMemo } from "react"
import Svg, { G, Path, Rect, Text as SvgText } from "react-native-svg"
import { businessInitials, shoppingQrPath } from "./shopping-code-qr"

export const POSTER_WIDTH = 600
export const POSTER_HEIGHT = 846 // A6 portrait (105 × 148 mm)

const INK = LAGOON.light.ink
const PAPER = LAGOON.light.paper
const palette = GREEN_TILL_THEME.light

/**
 * The private shopping access code as a printable card (Workshop
 * scan-to-join 02 poster). Drawn entirely in SVG so the same view becomes
 * the shared PNG (`toDataURL`) and the A6 print card. Always light: it is
 * paper, whatever the app theme.
 */
export const ShoppingCodePoster = forwardRef<
  Svg,
  { url: string; codeHint: string; businessName: string; width: number }
>(function ShoppingCodePoster({ url, codeHint, businessName, width }, ref) {
  const qr = useMemo(() => shoppingQrPath(url), [url])
  const qrBox = 380
  const quiet = 4
  const scale = qrBox / (qr.size + quiet * 2)
  const qrX = (POSTER_WIDTH - qrBox) / 2
  const qrY = 236
  const name =
    businessName.length > 26 ? `${businessName.slice(0, 25)}…` : businessName
  return (
    <Svg
      ref={ref}
      accessibilityLabel={`Shopping access code for ${businessName}`}
      height={(width * POSTER_HEIGHT) / POSTER_WIDTH}
      viewBox={`0 0 ${POSTER_WIDTH} ${POSTER_HEIGHT}`}
      width={width}
    >
      <Rect
        fill={PAPER}
        height={POSTER_HEIGHT}
        rx={36}
        width={POSTER_WIDTH}
        x={0}
        y={0}
      />
      <G transform="rotate(8 520 64)">
        <Rect
          fill="none"
          height={40}
          rx={8}
          stroke={palette.roseForeground}
          strokeWidth={3}
          width={128}
          x={456}
          y={44}
        />
        <SvgText
          fill={palette.roseForeground}
          fontSize={20}
          fontWeight="800"
          letterSpacing={3}
          textAnchor="middle"
          x={520}
          y={71}
        >
          PRIVATE
        </SvgText>
      </G>
      <Rect fill={palette.lilac} height={56} rx={16} width={56} x={48} y={48} />
      <SvgText
        fill={palette.lilacForeground}
        fontSize={22}
        fontWeight="800"
        textAnchor="middle"
        x={76}
        y={84}
      >
        {businessInitials(businessName)}
      </SvgText>
      <SvgText fill={INK} fontSize={26} fontWeight="800" x={120} y={86}>
        {name}
      </SvgText>
      <SvgText
        fill={INK}
        fontSize={44}
        fontWeight="800"
        letterSpacing={-1}
        textAnchor="middle"
        x={POSTER_WIDTH / 2}
        y={194}
      >
        Scan to shop for us
      </SvgText>
      <Rect
        fill={PAPER}
        height={qrBox}
        rx={20}
        stroke={LAGOON.light.line}
        strokeWidth={2}
        width={qrBox}
        x={qrX}
        y={qrY}
      />
      <Path
        d={qr.path}
        fill={INK}
        transform={`translate(${qrX + quiet * scale} ${qrY + quiet * scale}) scale(${scale})`}
      />
      <SvgText
        fill={INK}
        fontSize={30}
        fontWeight="800"
        letterSpacing={4}
        textAnchor="middle"
        x={POSTER_WIDTH / 2}
        y={680}
      >
        {codeHint}
      </SvgText>
      <Rect
        fill={palette.stageCenter}
        height={84}
        rx={22}
        width={504}
        x={48}
        y={714}
      />
      <SvgText
        fill={INK}
        fontSize={23}
        fontWeight="700"
        textAnchor="middle"
        x={POSTER_WIDTH / 2}
        y={764}
      >
        Open ẸwáTrade and tap Scan code
      </SvgText>
    </Svg>
  )
})
