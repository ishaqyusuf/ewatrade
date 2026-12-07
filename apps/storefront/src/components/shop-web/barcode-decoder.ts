"use client"

/**
 * Decoder seam for the web scanner. Today: the browser's own
 * `BarcodeDetector` (Chrome on Android, Edge, Samsung Internet). iPhone
 * Safari has none, so there the scanner offers typing the barcode instead.
 * A wasm decoder (e.g. `barcode-detector`, zxing-wasm) drops in here later
 * without touching the scanner UI.
 */
export type BarcodeDecoder = {
  detect(source: HTMLVideoElement): Promise<string[]>
}

const PRODUCT_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
] as const

type NativeDetector = {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>
}
type NativeDetectorClass = {
  new (options?: { formats?: string[] }): NativeDetector
  getSupportedFormats?: () => Promise<string[]>
}

export async function createBarcodeDecoder(): Promise<BarcodeDecoder | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass })
    .BarcodeDetector
  if (!Native) return null
  try {
    const supported = (await Native.getSupportedFormats?.()) ?? [
      ...PRODUCT_FORMATS,
    ]
    const formats = PRODUCT_FORMATS.filter((format) =>
      supported.includes(format),
    )
    if (!formats.length) return null
    const detector = new Native({ formats })
    return {
      async detect(source) {
        const found = await detector.detect(source)
        return found.map((entry) => entry.rawValue.trim()).filter(Boolean)
      },
    }
  } catch {
    return null
  }
}
