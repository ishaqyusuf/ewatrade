/**
 * Minimal TrueType reader: turns a short string into one SVG path using the
 * font's own outlines. Lettermarks are drawn as paths, so rendering never
 * needs installed fonts, fontconfig or Pango. Supports cmap formats 4/12 and
 * simple + composite glyphs (accented capitals such as Ẹ are composites).
 */

type Table = { offset: number; length: number }

export type TrueTypeFont = {
  unitsPerEm: number
  capHeight: number
  glyphFor(codePoint: number): number
  advance(glyph: number): number
  contours(glyph: number): Point[][]
}

type Point = { x: number; y: number; on: boolean }

export function parseTrueType(bytes: Uint8Array): TrueTypeFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = new Map<string, Table>()
  const count = view.getUint16(4)
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16
    const tag = String.fromCharCode(
      view.getUint8(record),
      view.getUint8(record + 1),
      view.getUint8(record + 2),
      view.getUint8(record + 3),
    )
    tables.set(tag, {
      offset: view.getUint32(record + 8),
      length: view.getUint32(record + 12),
    })
  }
  const table = (tag: string) => {
    const found = tables.get(tag)
    if (!found) throw new Error(`Font table ${tag} is missing.`)
    return found
  }
  const head = table("head").offset
  const unitsPerEm = view.getUint16(head + 18)
  const longLoca = view.getInt16(head + 50) === 1
  const numGlyphs = view.getUint16(table("maxp").offset + 4)
  const metricsCount = view.getUint16(table("hhea").offset + 34)
  const hmtx = table("hmtx").offset
  const loca = table("loca").offset
  const glyf = table("glyf").offset
  const os2 = tables.get("OS/2")
  const capHeight =
    os2 && view.getUint16(os2.offset) >= 2
      ? view.getInt16(os2.offset + 88)
      : Math.round(unitsPerEm * 0.7)

  // cmap: prefer full Unicode (format 12), else BMP (format 4).
  const cmap = table("cmap").offset
  let format4 = -1
  let format12 = -1
  for (let i = 0; i < view.getUint16(cmap + 2); i++) {
    const record = cmap + 4 + i * 8
    const platform = view.getUint16(record)
    const encoding = view.getUint16(record + 2)
    const sub = cmap + view.getUint32(record + 4)
    const format = view.getUint16(sub)
    if (
      format === 12 &&
      (platform === 0 || (platform === 3 && encoding === 10))
    )
      format12 = sub
    if (format === 4 && (platform === 0 || (platform === 3 && encoding === 1)))
      format4 = sub
  }

  function glyphFor(codePoint: number) {
    if (format12 >= 0) {
      const groups = view.getUint32(format12 + 12)
      for (let i = 0; i < groups; i++) {
        const group = format12 + 16 + i * 12
        const start = view.getUint32(group)
        const end = view.getUint32(group + 4)
        if (codePoint >= start && codePoint <= end)
          return view.getUint32(group + 8) + (codePoint - start)
      }
      return 0
    }
    if (format4 < 0 || codePoint > 0xffff) return 0
    const segX2 = view.getUint16(format4 + 6)
    const ends = format4 + 14
    const starts = ends + segX2 + 2
    const deltas = starts + segX2
    const ranges = deltas + segX2
    for (let i = 0; i < segX2; i += 2) {
      const end = view.getUint16(ends + i)
      if (codePoint > end) continue
      const start = view.getUint16(starts + i)
      if (codePoint < start) return 0
      const delta = view.getInt16(deltas + i)
      const rangeOffset = view.getUint16(ranges + i)
      if (rangeOffset === 0) return (codePoint + delta) & 0xffff
      const glyph = view.getUint16(
        ranges + i + rangeOffset + (codePoint - start) * 2,
      )
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff
    }
    return 0
  }

  function advance(glyph: number) {
    const index = Math.min(glyph, metricsCount - 1)
    return view.getUint16(hmtx + index * 4)
  }

  function glyphRange(glyph: number) {
    if (glyph >= numGlyphs) return null
    const start = longLoca
      ? view.getUint32(loca + glyph * 4)
      : view.getUint16(loca + glyph * 2) * 2
    const end = longLoca
      ? view.getUint32(loca + (glyph + 1) * 4)
      : view.getUint16(loca + (glyph + 1) * 2) * 2
    return end > start ? glyf + start : null
  }

  function contours(glyph: number, depth = 0): Point[][] {
    const at = glyphRange(glyph)
    if (at === null || depth > 4) return []
    const contourCount = view.getInt16(at)
    if (contourCount >= 0) return simple(at, contourCount)
    // Composite glyph.
    const result: Point[][] = []
    let cursor = at + 10
    for (;;) {
      const flags = view.getUint16(cursor)
      const component = view.getUint16(cursor + 2)
      cursor += 4
      let dx = 0
      let dy = 0
      if (flags & 0x0001) {
        dx = view.getInt16(cursor)
        dy = view.getInt16(cursor + 2)
        cursor += 4
      } else {
        dx = view.getInt8(cursor)
        dy = view.getInt8(cursor + 1)
        cursor += 2
      }
      if (!(flags & 0x0002)) {
        dx = 0 // point-matching offsets are not used by these fonts
        dy = 0
      }
      let [a, b, c, d] = [1, 0, 0, 1]
      const f2dot14 = (offset: number) => view.getInt16(offset) / 16384
      if (flags & 0x0008) {
        a = d = f2dot14(cursor)
        cursor += 2
      } else if (flags & 0x0040) {
        a = f2dot14(cursor)
        d = f2dot14(cursor + 2)
        cursor += 4
      } else if (flags & 0x0080) {
        a = f2dot14(cursor)
        b = f2dot14(cursor + 2)
        c = f2dot14(cursor + 4)
        d = f2dot14(cursor + 6)
        cursor += 8
      }
      for (const contour of contours(component, depth + 1))
        result.push(
          contour.map((p) => ({
            x: a * p.x + c * p.y + dx,
            y: b * p.x + d * p.y + dy,
            on: p.on,
          })),
        )
      if (!(flags & 0x0020)) break
    }
    return result
  }

  function simple(at: number, contourCount: number): Point[][] {
    const endPoints: number[] = []
    for (let i = 0; i < contourCount; i++)
      endPoints.push(view.getUint16(at + 10 + i * 2))
    const pointCount = (endPoints[contourCount - 1] ?? -1) + 1
    let cursor = at + 10 + contourCount * 2
    cursor += 2 + view.getUint16(cursor) // skip instructions
    const flags: number[] = []
    while (flags.length < pointCount) {
      const flag = view.getUint8(cursor++)
      flags.push(flag)
      if (flag & 0x08) {
        const repeat = view.getUint8(cursor++)
        for (let r = 0; r < repeat; r++) flags.push(flag)
      }
    }
    const read = (short: number, same: number) => {
      const values: number[] = []
      let value = 0
      for (const flag of flags) {
        if (flag & short) {
          const delta = view.getUint8(cursor++)
          value += flag & same ? delta : -delta
        } else if (!(flag & same)) {
          value += view.getInt16(cursor)
          cursor += 2
        }
        values.push(value)
      }
      return values
    }
    const xs = read(0x02, 0x10)
    const ys = read(0x04, 0x20)
    const result: Point[][] = []
    let start = 0
    for (const end of endPoints) {
      const contour: Point[] = []
      for (let i = start; i <= end; i++)
        contour.push({
          x: xs[i] ?? 0,
          y: ys[i] ?? 0,
          on: ((flags[i] ?? 0) & 1) === 1,
        })
      result.push(contour)
      start = end + 1
    }
    return result
  }

  return {
    unitsPerEm,
    capHeight,
    glyphFor,
    advance,
    contours: (g) => contours(g),
  }
}

const round = (n: number) => Math.round(n * 100) / 100

type OutlinePoint = { x: number; y: number; on: boolean }

/** Quadratic outline of one contour as SVG path commands (y already flipped). */
function contourPath(points: OutlinePoint[]) {
  const count = points.length
  if (count === 0) return ""
  const at = (index: number): OutlinePoint =>
    points[((index % count) + count) % count] as OutlinePoint
  const mid = (p: OutlinePoint, q: OutlinePoint): OutlinePoint => ({
    x: (p.x + q.x) / 2,
    y: (p.y + q.y) / 2,
    on: true,
  })
  const firstOn = points.findIndex((p) => p.on)
  // All-off-curve contours start at an implied on-curve midpoint.
  const ordered: OutlinePoint[] =
    firstOn >= 0
      ? Array.from({ length: count }, (_, i) => at(firstOn + i))
      : [mid(at(-1), at(0)), ...points]
  const point = (index: number): OutlinePoint =>
    ordered[index % ordered.length] as OutlinePoint
  const start = point(0)
  let d = `M${round(start.x)} ${round(start.y)}`
  for (let i = 1; i <= ordered.length; i++) {
    const p = point(i)
    const prev = point(i - 1)
    if (p.on) {
      if (prev.on) d += `L${round(p.x)} ${round(p.y)}`
      continue
    }
    const next = point(i + 1)
    const end = next.on ? next : mid(p, next)
    d += `Q${round(p.x)} ${round(p.y)} ${round(end.x)} ${round(end.y)}`
    if (next.on) i++
  }
  return `${d}Z`
}

/**
 * One SVG path for `text` at `fontSize`, with the baseline at y=0 and the
 * pen starting at x=0. Unknown characters are skipped.
 */
export function textOutline(
  font: TrueTypeFont,
  text: string,
  fontSize: number,
) {
  const scale = fontSize / font.unitsPerEm
  let pen = 0
  let d = ""
  for (const char of text) {
    // Fall back to the base letter (Ẹ → E) when the font lacks the accent.
    const glyph =
      font.glyphFor(char.codePointAt(0) ?? 0) ||
      font.glyphFor(char.normalize("NFD").codePointAt(0) ?? 0)
    if (!glyph) continue
    for (const contour of font.contours(glyph))
      d += contourPath(
        contour.map((p) => ({
          x: pen + p.x * scale,
          y: -p.y * scale,
          on: p.on,
        })),
      )
    pen += font.advance(glyph) * scale
  }
  return { d, width: pen, capHeight: font.capHeight * scale }
}
