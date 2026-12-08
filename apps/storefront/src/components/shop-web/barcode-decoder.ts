"use client"

/**
 * Decoder seam for the web scanner. The browser's own `BarcodeDetector`
 * where it reads product barcodes (Chrome on Android, Edge, Samsung
 * Internet); everywhere else, iPhone Safari included, the `barcode-detector`
 * package (ZXing-C++ wasm). The package and its wasm load only when the
 * scanner opens, and the wasm comes from this site, never a CDN.
 */
export type BarcodeDecoder = {
  detect(source: HTMLVideoElement): Promise<string[]>
}

export const PRODUCT_FORMATS = [
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "code_128",
  "code_39",
  "itf",
] as const

/** Same-origin copy of zxing-wasm's reader (hash-checked in a unit test). */
export function zxingReaderWasmPath(version: string) {
  return `/vendor/zxing/zxing_reader-${version}.wasm`
}

type Detector = {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}
type DetectorClass = {
  new (options?: { formats?: string[] }): Detector
  getSupportedFormats?: () => Promise<readonly string[]>
}

async function productDecoder(
  Detector: DetectorClass,
): Promise<BarcodeDecoder | null> {
  const supported = (await Detector.getSupportedFormats?.()) ?? [
    ...PRODUCT_FORMATS,
  ]
  const formats = PRODUCT_FORMATS.filter((format) => supported.includes(format))
  if (!formats.length) return null
  const detector = new Detector({ formats })
  return {
    async detect(source) {
      const found = await detector.detect(source)
      return found.map((entry) => entry.rawValue.trim()).filter(Boolean)
    },
  }
}

async function nativeDecoder() {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass })
    .BarcodeDetector
  if (!Native) return null
  try {
    return await productDecoder(Native)
  } catch {
    return null
  }
}

let wasmDecoder: Promise<BarcodeDecoder | null> | null = null

function loadWasmDecoder() {
  wasmDecoder ??= (async () => {
    const zxing = await import("barcode-detector/ponyfill")
    const wasmPath = zxingReaderWasmPath(zxing.ZXING_WASM_VERSION)
    await zxing.prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) =>
          path.endsWith(".wasm") ? wasmPath : prefix + path,
      },
      fireImmediately: true,
    })
    return productDecoder(zxing.BarcodeDetector as unknown as DetectorClass)
  })().catch(() => {
    // A failed download can be retried the next time the scanner opens.
    wasmDecoder = null
    return null
  })
  return wasmDecoder
}

/** Null when neither the browser nor the wasm reader can decode here. */
export async function createBarcodeDecoder(): Promise<BarcodeDecoder | null> {
  return (await nativeDecoder()) ?? loadWasmDecoder()
}
