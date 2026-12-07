"use client"

import QRCode from "qrcode"
import { useEffect, useState } from "react"

/** Scannable QR as inline SVG (cashier's till scanner, or a phone camera). */
export function QrCode({ value, label }: { value: string; label: string }) {
  const [svg, setSvg] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    QRCode.toString(value, {
      type: "svg",
      margin: 0,
      errorCorrectionLevel: "M",
    })
      .then((markup) => {
        if (live) setSvg(markup)
      })
      .catch(() => setSvg(null))
    return () => {
      live = false
    }
  }, [value])
  return (
    <div
      role="img"
      aria-label={label}
      // qrcode builds the SVG from the value alone (paths only, no text).
      // biome-ignore lint/security/noDangerouslySetInnerHtml: generated SVG markup
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
      style={svg ? undefined : { aspectRatio: "1" }}
    />
  )
}
