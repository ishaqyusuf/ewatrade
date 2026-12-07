import QRCode from "qrcode"

/**
 * One SVG path drawing every dark module of a QR code for `text`, in module
 * units (0…size). Error correction M keeps a printed card readable when it is
 * creased or partly covered.
 */
export function shoppingQrPath(text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" })
  const { size, data } = modules
  let path = ""
  for (let row = 0; row < size; row++) {
    let run = -1
    for (let column = 0; column <= size; column++) {
      const dark = column < size && data[row * size + column] === 1
      if (dark && run < 0) run = column
      if (!dark && run >= 0) {
        path += `M${run} ${row}h${column - run}v1h${run - column}z`
        run = -1
      }
    }
  }
  return { path, size }
}

/** Two-letter mark for a business without a logo. */
export function businessInitials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  )
}

/** Cache-safe file name for the shared poster image. */
export function shoppingPosterFileName(
  businessName: string,
  format: "image" | "print",
) {
  const slug =
    businessName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "business"
  return `${slug}-shopping-code${format === "print" ? "-card" : ""}.png`
}
