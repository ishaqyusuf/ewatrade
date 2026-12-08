import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import {
  ZXING_WASM_SHA256,
  ZXING_WASM_VERSION,
} from "barcode-detector/ponyfill"
import { zxingReaderWasmPath } from "./barcode-decoder"

describe("zxing reader wasm", () => {
  test("the served copy is the installed package's reader", async () => {
    // Upgrading barcode-detector/zxing-wasm: copy
    // node_modules/zxing-wasm/dist/reader/zxing_reader.wasm to this path.
    const path = zxingReaderWasmPath(ZXING_WASM_VERSION)
    const bytes = await readFile(join(import.meta.dir, "../../../public", path))
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      ZXING_WASM_SHA256,
    )
  })
})
