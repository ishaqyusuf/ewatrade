import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { openSync } from "fontkit"
import sharp from "sharp"

const repo = fileURLToPath(new URL("../../../", import.meta.url))
const artwork = new URL("./", import.meta.url)
const output = process.argv[2] && resolve(process.argv[2])
if (!output) {
  throw new Error(
    "Usage: bun render-proof.mjs <output directory> [raw capture directory]",
  )
}

const brandDirectory = resolve(repo, "apps/marketing/public/brand")
const fontDirectory = resolve(repo, "apps/dashboard/public/fonts")
const display = openSync(
  resolve(repo, "apps/marketing/public/shop-v3/cal-sans.woff2"),
)
const sans = openSync(resolve(fontDirectory, "figtree-600.ttf"))
const body = openSync(resolve(fontDirectory, "figtree-500.ttf"))
const { cards, featureGraphic, referenceSources, workspace } = JSON.parse(
  await readFile(new URL("gallery-cards.json", artwork)),
)
const rawInput = process.argv[3] && resolve(process.argv[3])
const reviewFont = await readFile(resolve(fontDirectory, "figtree-600.ttf"))
const reverseLockup = await readFile(
  resolve(brandDirectory, "ewatrade-logo-precision-rise-v1-reverse.svg"),
)

// 03 Close-up, picked in the Workshop on 11 December 2026: a brand-green band
// over paper, a handset with the full screen, and a close-up cropped from the
// same capture.
const colors = {
  ink: "#182420",
  green: "#17684F",
  paper: "#F2F6EF",
  support: "#DCEFE4",
  handset: "#111814",
  handsetEdge: "#34413B",
  screen: "#F0F3F8",
  handsetShadow: "rgb(24,36,32)",
  lensShadow: "rgb(12,40,30)",
}

// Type and spacing in design units. One unit is 1/1320 of a phone canvas.
const type = {
  brandHeight: 60,
  side: 100,
  headlineLeading: 1.02,
  headlineTracking: -0.012,
  support: 48,
  supportGap: 36,
  supportLeading: 1.34,
  supportMeasure: 22,
}
// Baselines follow the CSS line box as Chrome lays it out on macOS: half the
// leading plus the font's horizontal-header ascender.
function baselineOffset(font, size, lineHeight) {
  const ascent = (font.ascent * size) / font.unitsPerEm
  const descent = (-font.descent * size) / font.unitsPerEm
  return (lineHeight - ascent - descent) / 2 + ascent
}

const phone = { bezel: 0.03, bodyRadius: 0.13, screenRadius: 0.1 }
const tablet = {
  bezel: 0.022,
  bodyRadius: 0.048,
  screenRadius: 0.026,
  ring: 0.0035,
}
const appStore = {
  split: 1210,
  brandTop: 104,
  copyTop: 168,
  copyTopAfterBrand: 56,
  headline: 124,
  device: phone,
  deviceWidth: 0.72,
  deviceTop: 750,
  deviceTopWithBrand: 800,
  lensWidth: 0.86,
}
const formats = [
  {
    id: "android",
    label: "Google Play · Android phone",
    source: "android",
    placement: "android",
    note: "Light-mode references. Cards without Android captures use labeled iPhone references.",
    width: 1080,
    height: 1920,
    layout: {
      ...appStore,
      split: 1000,
      brandTop: 80,
      copyTop: 124,
      copyTopAfterBrand: 44,
      headline: 120,
      deviceWidth: 0.6,
      deviceTop: 640,
      deviceTopWithBrand: 700,
      lensWidth: 0.88,
    },
  },
  {
    id: "iphone-medium",
    label: "App Store · iPhone medium",
    source: "iphone",
    placement: "iphone",
    note: "The 6.9-inch layout scaled to the medium slot. Close-ups come from the same iPhone captures.",
    width: 1206,
    height: 2622,
    layout: appStore,
  },
  {
    id: "iphone",
    label: "App Store · iPhone large",
    source: "iphone",
    placement: "iphone",
    note: "Light-mode handset references. The receipt records the source device and close-up crop for each card.",
    width: 1320,
    height: 2868,
    layout: appStore,
  },
  {
    id: "ipad",
    label: "App Store · 13-inch iPad",
    source: "ipad",
    placement: "ipad",
    note: "Native iPad captures. The iPad runs off the bottom of each card at a gap between rows, and each close-up is cropped from the same iPad screen.",
    design: "ipad-01 Bleed, picked in the Workshop on 11 December 2026",
    width: 2064,
    height: 2752,
    unit: 1.5,
    // ipad-01 Bleed: a large framed iPad runs off the bottom of the card. The
    // capture crop ends at the bleed row, and each close-up is drawn at
    // lensScale card pixels per capture pixel.
    layout: {
      ...appStore,
      split: 1600 / 1.5,
      device: tablet,
      deviceWidth: 0.9,
      bleed: true,
      lensMargin: 56,
      handsetShadow: { offset: 30, deviation: 45, opacity: 0.22 },
    },
  },
].map((format) => ({ unit: format.width / 1320, ...format }))

function escapeXml(value) {
  return String(value).replace(
    /[<>&"']/g,
    (character) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[character],
  )
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex")
}

function dataUrl(bytes, type) {
  return `data:${type};base64,${bytes.toString("base64")}`
}

function svg(width, height, contents) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${contents}</svg>`
}

function outlinedText(
  text,
  font,
  size,
  x,
  y,
  color,
  availableWidth = Number.POSITIVE_INFINITY,
) {
  const line = font.layout(text)
  const scale = Math.min(
    size / font.unitsPerEm,
    availableWidth / line.advanceWidth,
  )
  let position = 0
  const glyphs = line.glyphs.map((glyph, index) => {
    const { xAdvance, xOffset, yOffset } = line.positions[index]
    const path = `<path transform="translate(${position + xOffset} ${yOffset})" d="${glyph.path.toSVG()}" />`
    position += xAdvance
    return path
  })
  return `<g aria-label="${escapeXml(text)}" fill="${color}" transform="translate(${x} ${y}) scale(${scale} -${scale})">${glyphs.join("")}</g>`
}

function placeImage(bytes, type, x, y, width, height) {
  return `<image x="${x}" y="${y}" width="${width}" height="${height}" xlink:href="${dataUrl(bytes, type)}"/>`
}

const round = (value) => Math.round(value * 100) / 100

function textWidth(text, font, size, tracking = 0) {
  const line = font.layout(text)
  const spacing = tracking * font.unitsPerEm * line.glyphs.length
  return ((line.advanceWidth + spacing) * size) / font.unitsPerEm
}

function textLine(text, font, size, x, baseline, color, tracking = 0) {
  const line = font.layout(text)
  const scale = size / font.unitsPerEm
  let position = 0
  const glyphs = line.glyphs.map((glyph, index) => {
    const { xAdvance, xOffset, yOffset } = line.positions[index]
    const path = `<path transform="translate(${position + xOffset} ${yOffset})" d="${glyph.path.toSVG()}" />`
    position += xAdvance + tracking * font.unitsPerEm
    return path
  })
  return `<g aria-label="${escapeXml(text)}" fill="${color}" transform="translate(${round(x)} ${round(baseline)}) scale(${scale} -${scale})">${glyphs.join("")}</g>`
}

function wrap(text, font, size, width) {
  const lines = []
  for (const word of text.split(" ")) {
    const line = lines.at(-1)
    if (line && textWidth(`${line} ${word}`, font, size) <= width) {
      lines[lines.length - 1] = `${line} ${word}`
    } else {
      lines.push(word)
    }
  }
  return lines
}

function region({ left, top, width, height }) {
  return { left, top, width, height }
}

function placeCapture(bytes, { x, y, width, height }) {
  return `<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="none" xlink:href="${dataUrl(bytes, "image/png")}"/>`
}

function roundRect({ x, y, width, height }, radius, attributes = "") {
  return `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${round(radius)}" ${attributes}/>`
}

function blur(id, deviation) {
  return `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(deviation)}"/></filter>`
}

// The handset shows the whole capture below the status bar, unaltered apart
// from proportional resizing and the rounded screen corners.
function device(spec, x, y, width, crop) {
  const scale = (width * (1 - 2 * spec.bezel)) / crop.width
  const screenTop = y + width * spec.bezel
  return {
    x,
    y,
    width,
    height: width * 2 * spec.bezel + crop.height * scale,
    scale,
    screenTop,
    bodyRadius: width * spec.bodyRadius,
    screenRadius: width * spec.screenRadius,
    screen: {
      x: Math.round(x + width * spec.bezel),
      y: Math.round(screenTop),
      width: Math.round(width * (1 - 2 * spec.bezel)),
      height: Math.round(crop.height * scale),
    },
  }
}

function lens(closeUp, width, centre, handset, crop, lensBottomAt) {
  const scale = width / closeUp.width
  const height = closeUp.height * scale
  const bottom = handset.screenTop + (lensBottomAt - crop.top) * handset.scale
  const rect = {
    x: Math.round(centre - width / 2),
    y: Math.round(bottom - height),
    width: Math.round(width),
    height: Math.round(height),
  }
  const row = (y) =>
    Math.round((y - handset.screenTop) / handset.scale + crop.top)
  return {
    rect,
    radius: closeUp.radius * scale,
    coveredRows: [row(rect.y), row(rect.y + rect.height)],
  }
}

// A close-up edge should fall in a gap between rows of the screen behind it.
// Text, icons and the sides of cards make sharp steps between neighbouring
// pixels; shadows and empty rows do not. Check the visible rows just outside
// each edge, away from the screen sides.
function rowClear({ data, info }, crop, row) {
  for (let x = crop.left + 64; x < crop.left + crop.width - 65; x++) {
    const offset = (row * info.width + x) * info.channels
    for (let channel = 0; channel < 3; channel++) {
      const step =
        data[offset + channel] - data[offset + info.channels + channel]
      if (Math.abs(step) > 16) return false
    }
  }
  return true
}

function edgeClear(pixels, crop, [top, bottom]) {
  const rows = [top - 4, top - 3, top - 2, bottom + 1, bottom + 2, bottom + 3]
  return rows.every(
    (row) =>
      row < crop.top ||
      row >= crop.top + crop.height ||
      rowClear(pixels, crop, row),
  )
}

// Every edge that cuts the iPad screen (the bleed at the card bottom and both
// close-up edges) must fall in a gap: the two capture rows on each side of the
// cut have no text or control edges.
function cutClear(pixels, crop, row) {
  return [row - 2, row - 1, row, row + 1].every((each) =>
    rowClear(pixels, crop, each),
  )
}

function captureLayers(
  handset,
  closeUp,
  images,
  shadows,
  handsetShadow = {
    offset: handset.width * 0.05,
    deviation: handset.width * 0.06,
    opacity: 0.2,
  },
) {
  const shadowOffset = handsetShadow.offset
  const ring = handset.width * (handset.ring ?? 0.0045)
  const screenClip = handset.screenClip ?? handset.screen
  return {
    defs: `
        ${blur("handset-shadow", handsetShadow.deviation)}
        ${shadows.map(({ deviation }, index) => blur(`close-up-shadow-${index}`, deviation)).join("")}
        <clipPath id="screen">${roundRect(screenClip, handset.screenRadius)}</clipPath>
        <clipPath id="close-up-crop">${roundRect(closeUp.rect, closeUp.radius)}</clipPath>`,
    layers: `
      <g id="handset">
        ${roundRect({ ...handset, y: handset.y + shadowOffset }, handset.bodyRadius, `fill="${colors.handsetShadow}" opacity="${String(handsetShadow.opacity).replace(/^0/, "")}" filter="url(#handset-shadow)"`)}
        ${roundRect(handset, handset.bodyRadius, `fill="${colors.handset}"`)}
        ${roundRect({ x: handset.x + ring / 2, y: handset.y + ring / 2, width: handset.width - ring, height: handset.height - ring }, handset.bodyRadius - ring / 2, `fill="none" stroke="${colors.handsetEdge}" stroke-width="${round(ring)}"`)}
        ${roundRect(screenClip, handset.screenRadius, `fill="${colors.screen}"`)}
        <g id="native-capture" clip-path="url(#screen)">${placeCapture(images.screen, handset.screen)}</g>
      </g>
      <g id="close-up">
        ${shadows.map(({ offset, opacity }, index) => roundRect({ ...closeUp.rect, y: closeUp.rect.y + offset }, closeUp.radius, `fill="${colors.lensShadow}" opacity="${opacity}" filter="url(#close-up-shadow-${index})"`)).join("")}
        <g clip-path="url(#close-up-crop)">${placeCapture(images.closeUp, closeUp.rect)}</g>
      </g>`,
  }
}

// A handset with the whole screen below the copy, and the close-up laid over
// its source.
function handsetLayout(
  { width, unit, layout },
  capture,
  placement,
  branded,
  pixels,
) {
  const deviceWidth = layout.deviceWidth * width
  const deviceTop =
    (branded ? layout.deviceTopWithBrand : layout.deviceTop) * unit
  const handset = device(
    layout.device,
    (width - deviceWidth) / 2,
    deviceTop,
    deviceWidth,
    capture.crop,
  )
  const closeUp = lens(
    capture.closeUp,
    (placement.width ?? layout.lensWidth) * width,
    width / 2,
    handset,
    capture.crop,
    placement.lensBottomAt,
  )
  return {
    handset,
    closeUp,
    closeUpReceipt: {
      crop: region(capture.closeUp),
      radius: capture.closeUp.radius,
      lensWidth: placement.width ?? layout.lensWidth,
      lensBottomAt: placement.lensBottomAt,
      rect: closeUp.rect,
      coveredRows: closeUp.coveredRows,
      edgesClear: edgeClear(pixels, capture.crop, closeUp.coveredRows),
    },
  }
}

// ipad-01 Bleed. The capture crop ends at the bleed row, which lines up with
// the bottom of the card, so the iPad runs off the card in a gap between rows.
// The close-up is wider than the screen and covers its whole source.
function bleedLayout(
  { id, width, height, layout },
  capture,
  placement,
  pixels,
) {
  const { crop } = capture
  const deviceWidth = layout.deviceWidth * width
  const scale = (deviceWidth * (1 - 2 * layout.device.bezel)) / crop.width
  const screenTop = height - crop.height * scale
  const handset = device(
    layout.device,
    (width - deviceWidth) / 2,
    screenTop - deviceWidth * layout.device.bezel,
    deviceWidth,
    crop,
  )
  // Carry the frame and the rounded screen below the card edge.
  const reach = handset.bodyRadius * 2
  handset.ring = layout.device.ring
  handset.height += reach
  handset.screen.height = height - handset.screen.y
  handset.screenClip = {
    ...handset.screen,
    height: handset.screen.height + reach,
  }
  const lensScale = Math.min(
    placement.lensScale,
    (width - 2 * layout.lensMargin) / capture.closeUp.width,
  )
  const closeUp = lens(
    capture.closeUp,
    capture.closeUp.width * lensScale,
    width / 2,
    handset,
    crop,
    placement.lensBottomAt,
  )
  const bleedRow = crop.top + crop.height
  const edges = [
    { edge: "bleed", row: bleedRow },
    { edge: "closeUpTop", row: closeUp.coveredRows[0] },
    { edge: "closeUpBottom", row: placement.lensBottomAt },
  ].map((each) => ({ ...each, clear: cutClear(pixels, crop, each.row) }))
  const source = capture.closeUp
  const name = `${id} ${capture.file}`
  if (
    closeUp.coveredRows[0] > source.top + 2 ||
    placement.lensBottomAt < source.top + source.height - 2
  ) {
    throw new Error(`The close-up does not cover its source on ${name}`)
  }
  if (
    closeUp.rect.width < handset.screen.width + 20 ||
    closeUp.rect.x > handset.screen.x - 10
  ) {
    throw new Error(`The close-up is narrower than the screen on ${name}`)
  }
  for (const { edge, row, clear } of edges) {
    if (!clear) console.warn(`Check ${name}: the ${edge} edge cuts row ${row}`)
  }
  return {
    handset,
    closeUp,
    closeUpReceipt: {
      crop: region(source),
      radius: source.radius,
      lensScale: Math.round(lensScale * 1000) / 1000,
      lensBottomAt: placement.lensBottomAt,
      rect: closeUp.rect,
      coveredRows: closeUp.coveredRows,
      edgesClear: edges.every(({ clear }) => clear),
      bleed: {
        row: bleedRow,
        visibleRows: [crop.top, bleedRow],
        screenScale: round(scale),
      },
      edges,
    },
  }
}

function compose(format, card, index, capture, source) {
  const { width, height, unit, layout } = format
  const branded = index === 0
  const side = type.side * unit
  const column = width - side * 2
  let headlineSize = layout.headline * unit
  const widest = Math.max(
    ...card.headline.map((line) =>
      textWidth(line, display, headlineSize, type.headlineTracking),
    ),
  )
  if (widest > column) headlineSize *= (column / widest) * 0.995
  const headlineLeading = headlineSize * type.headlineLeading
  const headlineTop =
    (branded
      ? layout.brandTop + type.brandHeight + layout.copyTopAfterBrand
      : layout.copyTop) * unit
  const headline = card.headline
    .map((line, row) =>
      textLine(
        line,
        display,
        headlineSize,
        side,
        headlineTop +
          row * headlineLeading +
          baselineOffset(display, headlineSize, headlineLeading),
        "#FFFFFF",
        type.headlineTracking,
      ),
    )
    .join("")
  const supportSize = type.support * unit
  const supportLeading = supportSize * type.supportLeading
  const supportTop =
    headlineTop +
    card.headline.length * headlineLeading +
    type.supportGap * unit
  const supportLines = wrap(
    card.support,
    body,
    supportSize,
    Math.min(column, supportSize * type.supportMeasure),
  )
  const support = supportLines
    .map((line, row) =>
      textLine(
        line,
        body,
        supportSize,
        side,
        supportTop +
          row * supportLeading +
          baselineOffset(body, supportSize, supportLeading),
        colors.support,
      ),
    )
    .join("")
  const copyBottom = supportTop + supportLines.length * supportLeading

  const placement = capture.closeUp.placement[format.placement]
  const { handset, closeUp, closeUpReceipt } = layout.bleed
    ? bleedLayout(format, capture, placement, source.pixels)
    : handsetLayout(format, capture, placement, branded, source.pixels)
  if (copyBottom > Math.min(handset.y, closeUp.rect.y) - 8) {
    throw new Error(`Copy runs into the handset on ${format.id} ${card.id}`)
  }
  const { defs, layers } = captureLayers(
    handset,
    closeUp,
    source.images,
    [
      { offset: 36 * unit, deviation: 40 * unit, opacity: 0.28 },
      { offset: 8 * unit, deviation: 9 * unit, opacity: 0.16 },
    ],
    layout.handsetShadow && {
      offset: layout.handsetShadow.offset * unit,
      deviation: layout.handsetShadow.deviation * unit,
      opacity: layout.handsetShadow.opacity,
    },
  )
  const brandHeight = type.brandHeight * unit

  return {
    handset,
    closeUp: closeUpReceipt,
    artwork: svg(
      width,
      height,
      `
      <title>${escapeXml(card.headline.join(" "))} · ${escapeXml(format.label)} reference</title>
      <defs>${defs}
      </defs>
      <g id="backdrop">
        <rect width="${width}" height="${height}" fill="${colors.paper}"/>
        <rect width="${width}" height="${round(layout.split * unit)}" fill="${colors.green}"/>
      </g>
      ${branded ? `<g id="wordmark">${placeImage(reverseLockup, "image/svg+xml", side, layout.brandTop * unit, (brandHeight * 548) / 120, brandHeight)}</g>` : ""}
      <g id="headline">${headline}</g>
      <g id="support">${support}</g>
      ${layers}
    `,
    ),
  }
}

async function writeContactSheet(groups, { filename, cardWidth, title }) {
  const columns = groups[0].entries.length
  const sheetWidth = 264 + columns * (cardWidth + 24)
  const gutter = 20
  const frames = []
  let y = 133
  for (const group of groups) {
    const { format, entries } = group
    const cardHeight = Math.round((cardWidth * format.height) / format.width)
    frames.push({
      input: Buffer.from(
        svg(
          252,
          100,
          outlinedText(
            format.label.split(" · ")[0],
            display,
            28,
            0,
            31,
            colors.ink,
          ) +
            outlinedText(
              format.label.split(" · ")[1],
              sans,
              20,
              0,
              62,
              colors.green,
            ),
        ),
      ),
      left: 34,
      top: y + 8,
    })
    for (const [index, entry] of entries.entries()) {
      frames.push({
        input: await sharp(resolve(output, entry.png))
          .resize(cardWidth, cardHeight)
          .png()
          .toBuffer(),
        left: 266 + index * (cardWidth + 24),
        top: y,
      })
    }
    y += cardHeight + gutter
  }
  const background = svg(
    sheetWidth,
    y + 12,
    `
    <rect width="${sheetWidth}" height="${y + 12}" fill="#FBFCF9"/>
    ${outlinedText(title, display, 38, 34, 55, colors.ink)}
    ${outlinedText("Light-mode app references · Review only", sans, 18, 34, 91, colors.green)}
  `,
  )
  await sharp(Buffer.from(background))
    .composite(frames)
    .removeAlpha()
    .png()
    .toFile(resolve(output, filename))
}

function reviewPage(groups, feature) {
  const sections = (small) =>
    groups
      .map(
        ({ format, entries }) => `
    <section class="platform"${small ? "" : ` id="${format.id}"`}>
      <h3>${escapeXml(format.label)} <span>${format.width} × ${format.height}</span></h3>
      <p>${escapeXml(format.note)}</p>
      <div class="cards ${small ? "small" : ""}">${entries
        .map(
          (entry, index) => `
        <figure>
          <a href="${entry.png}"><img src="${entry.png}" width="${format.width}" height="${format.height}" alt="${escapeXml(cards[index].headline.join(" "))}"></a>
          ${small ? "" : `<figcaption>${escapeXml(entry.captureLabel)}. ${escapeXml(cards[index].reviewNote)} <a href="${entry.png}">Full-resolution PNG</a> · <a href="${entry.svg}">Editable SVG</a></figcaption>`}
        </figure>`,
        )
        .join("")}
      </div>
    </section>`,
      )
      .join("")
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>EwaTrade store listing proof</title>
    <style>
      @font-face{font-family:Figtree;src:url(${dataUrl(reviewFont, "font/ttf")})}
      :root{color:#182420;background:#f7f9f4;font:16px Figtree,system-ui,sans-serif}
      *{box-sizing:border-box} body{max-width:1120px;margin:auto;padding:clamp(20px,5vw,52px)}
      header{border-bottom:1px solid #c9d8cd;padding-bottom:24px} h1{font-size:clamp(32px,5vw,56px);letter-spacing:-.045em;margin:0 0 8px}
      h2{margin:36px 0 8px;font-size:26px} h3{margin:28px 0 5px;font-size:20px}
      h3 span{color:#4b6457;font-size:14px;margin-left:.5em;white-space:nowrap}
      p{line-height:1.55;margin:0 0 16px;max-width:70ch} a{color:#17684f}
      nav{display:flex;gap:1.25rem;flex-wrap:wrap} figure{margin:0;min-width:0}
      .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(8px,2vw,24px)}
      .cards.small{max-width:440px;grid-template-columns:repeat(3,minmax(0,1fr))}.cards img{display:block;width:100%;height:auto;border-radius:8px;border:1px solid #c9d8cd}
      figcaption{font-size:14px;line-height:1.5;margin-top:10px}
      figcaption a{display:inline-block}
      @media(max-width:600px){.cards:not(.small){grid-template-columns:1fr;gap:24px}}
    </style>
    <header><h1>EwaTrade store listing proof</h1>
    <p>All six cards show light-mode activity in ${escapeXml(workspace)}. Each caption names its capture device. Open any PNG to inspect the exported pixels.</p>
    <nav aria-label="Proof views">
      ${groups.map(({ format }) => `<a href="#${format.id}">${escapeXml(format.label.split(" · ")[1])}</a>`).join("")}
      <a href="#feature">Play feature graphic</a><a href="#thumbnails">Storefront thumbnails</a><a href="proof-receipt.json">Capture and export receipt</a>
    </nav></header>
    <main><h2>Full-size artwork</h2>${sections(false)}
    <h2 id="feature">Google Play feature graphic</h2>
    <figure><a href="${feature.png}"><img style="width:100%;height:auto" src="${feature.png}" width="1024" height="500" alt="${escapeXml(feature.altText)}"></a><figcaption><a href="${feature.svg}">Editable SVG</a></figcaption></figure>
    <h2 id="thumbnails">Storefront thumbnails</h2>${sections(true)}
    </main></html>`
}

async function exportArtwork(
  name,
  source,
  width,
  height,
  rasterSource = source,
) {
  const svgName = `${name}.svg`
  const png = `${name}.png`
  const bytes = await sharp(Buffer.from(rasterSource))
    .removeAlpha()
    .toColourspace("srgb")
    .png()
    .toBuffer()
  const info = await sharp(bytes).metadata()
  if (
    info.width !== width ||
    info.height !== height ||
    info.channels !== 3 ||
    info.depth !== "uchar" ||
    info.hasAlpha
  ) {
    throw new Error(`Unexpected proof export format for ${png}`)
  }
  await Promise.all([
    writeFile(resolve(output, svgName), source),
    writeFile(resolve(output, png), bytes),
  ])
  return { png, svg: svgName, sha256: sha256(bytes) }
}

// Sample the real app pixels once at their final size. Keep the original
// crops in the editable SVG.
async function rasterize(source, images, rects) {
  let raster = source
  for (const [key, rect] of Object.entries(rects)) {
    const sampled = await sharp(images[key])
      .resize(rect.width, rect.height, { fit: "fill", kernel: "lanczos3" })
      .png()
      .toBuffer()
    raster = raster.replace(
      dataUrl(images[key], "image/png"),
      dataUrl(sampled, "image/png"),
    )
  }
  return raster
}

async function writeFeatureGraphic() {
  const width = 1024
  const height = 500
  const { headline: lines, support: supportText, altText } = featureGraphic
  const card = cards.find(({ id }) => id === featureGraphic.card)
  const capture = card.captures.iphone
  const source = sources.get(capture.file)
  const handsetWidth = 250
  const handsetX = 640
  // Line the capture's focus row up with y = 250 in the graphic.
  const scale = (handsetWidth * (1 - 2 * phone.bezel)) / capture.crop.width
  const handset = device(
    phone,
    handsetX,
    250 -
      (handsetWidth * phone.bezel +
        (featureGraphic.focusRow - capture.crop.top) * scale),
    handsetWidth,
    capture.crop,
  )
  const closeUp = lens(
    capture.closeUp,
    312,
    handsetX + handsetWidth / 2,
    handset,
    capture.crop,
    featureGraphic.lensBottomAt,
  )

  const brandHeight = 36
  const headlineSize = 50
  const headlineLeading = headlineSize * type.headlineLeading
  const supportSize = 21
  const supportLeading = supportSize * 1.2
  const copyHeight =
    brandHeight + 28 + lines.length * headlineLeading + 18 + supportLeading
  const brandTop = (height - copyHeight) / 2
  const headlineTop = brandTop + brandHeight + 28
  const supportTop = headlineTop + lines.length * headlineLeading + 18
  const textRight =
    56 +
    Math.max(
      ...lines.map((line) =>
        textWidth(line, display, headlineSize, type.headlineTracking),
      ),
      textWidth(supportText, sans, supportSize),
    )
  if (textRight > Math.min(closeUp.rect.x, handsetX) - 16) {
    throw new Error("Feature graphic copy runs into the handset")
  }
  const { defs, layers } = captureLayers(handset, closeUp, source.images, [
    { offset: 16, deviation: 18, opacity: 0.3 },
    { offset: 4, deviation: 5, opacity: 0.16 },
  ])
  const artwork = svg(
    width,
    height,
    `
    <title>${escapeXml(altText)}</title>
    <defs>${defs}
    </defs>
    <g id="backdrop">
      <rect width="${width}" height="${height}" fill="${colors.paper}"/>
      <rect width="690" height="${height}" fill="${colors.green}"/>
    </g>
    <g id="wordmark">${placeImage(reverseLockup, "image/svg+xml", 56, round(brandTop), (brandHeight * 548) / 120, brandHeight)}</g>
    <g id="headline">${lines
      .map((line, row) =>
        textLine(
          line,
          display,
          headlineSize,
          56,
          headlineTop +
            row * headlineLeading +
            baselineOffset(display, headlineSize, headlineLeading),
          "#FFFFFF",
          type.headlineTracking,
        ),
      )
      .join("")}</g>
    <g id="support">${textLine(supportText, sans, supportSize, 56, supportTop + baselineOffset(sans, supportSize, supportLeading), colors.support)}</g>
    ${layers}
  `,
  )
  return {
    ...(await exportArtwork(
      "play-feature-graphic",
      artwork,
      width,
      height,
      await rasterize(artwork, source.images, {
        screen: handset.screen,
        closeUp: closeUp.rect,
      }),
    )),
    width,
    height,
    altText,
    capture: `raw/${capture.file}`,
    crop: region(capture.crop),
    closeUp: {
      crop: region(capture.closeUp),
      radius: capture.closeUp.radius,
      lensBottomAt: featureGraphic.lensBottomAt,
      rect: closeUp.rect,
      coveredRows: closeUp.coveredRows,
      edgesClear: edgeClear(source.pixels, capture.crop, closeUp.coveredRows),
    },
  }
}

await mkdir(resolve(output, "raw"), { recursive: true })
const sources = new Map()
for (const card of cards) {
  for (const record of Object.values(card.captures)) {
    const reference = referenceSources[record.source]
    const directory = rawInput || resolve(repo, reference.archive)
    const source = await readFile(resolve(directory, record.file))
    if (sha256(source) !== record.sha256) {
      throw new Error(`Unexpected capture bytes for ${record.file}`)
    }
    await writeFile(resolve(output, "raw", record.file), source)
    sources.set(record.file, {
      pixels: await sharp(source)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true }),
      images: {
        screen: await sharp(source)
          .extract(region(record.crop))
          .png()
          .toBuffer(),
        closeUp: await sharp(source)
          .extract(region(record.closeUp))
          .png()
          .toBuffer(),
      },
    })
  }
}

const groups = await Promise.all(
  formats.map(async (format) => {
    const entries = await Promise.all(
      cards.map(async (card, index) => {
        const capture =
          card.captures[format.source] ??
          card.captures.iphone ??
          card.captures.android
        const { file, crop, source: captureSource } = capture
        const reference = referenceSources[captureSource]
        const source = sources.get(file)
        const name = `${format.id}-${card.id}-reference`
        const { artwork, handset, closeUp } = compose(
          format,
          card,
          index,
          capture,
          source,
        )
        if (!closeUp.edgesClear && !closeUp.edges) {
          console.warn(
            `Check ${name}: a close-up edge crosses capture rows ${closeUp.coveredRows.join("–")}`,
          )
        }
        return {
          ...(await exportArtwork(
            name,
            artwork,
            format.width,
            format.height,
            await rasterize(artwork, source.images, {
              screen: handset.screen,
              closeUp: closeUp.rect,
            }),
          )),
          capture: `raw/${file}`,
          captureSource,
          capturePlatform: reference.platform,
          captureLabel: `${reference.device} · ${reference.app}`,
          captureSha256: capture.sha256,
          crop: region(crop),
          visibleScreen: handset.screen,
          closeUp,
          headline: card.headline.join(" "),
          support: card.support,
          ...(format.id === "android" && {
            playAltTextDraft: card.playAltTextDraft,
          }),
        }
      }),
    )
    return { format, entries }
  }),
)

const receipt = {
  status: "Layout proof, reference only",
  design: "03 Close-up, picked in the Workshop on 11 December 2026",
  workspace,
  referenceSources,
  featureGraphic: await writeFeatureGraphic(),
  platforms: groups.map(({ format, entries }) => ({
    id: format.id,
    ...(format.design && { design: format.design }),
    width: format.width,
    height: format.height,
    note: format.note,
    entries,
  })),
}

await Promise.all([
  writeContactSheet(groups, {
    filename: "storefront-thumbnails.png",
    cardWidth: 135,
    title: "Storefront thumbnails",
  }),
  writeContactSheet(
    groups.map(({ format, entries }) => ({
      format,
      entries: entries.slice(0, 3),
    })),
    {
      filename: "readable-layouts-01-03.png",
      cardWidth: 306,
      title: "EwaTrade · Cards 1–3",
    },
  ),
  writeContactSheet(
    groups.map(({ format, entries }) => ({
      format,
      entries: entries.slice(3),
    })),
    {
      filename: "readable-layouts-04-06.png",
      cardWidth: 306,
      title: "EwaTrade · Cards 4–6",
    },
  ),
  writeFile(
    resolve(output, "index.html"),
    reviewPage(groups, receipt.featureGraphic),
  ),
  writeFile(
    resolve(output, "proof-receipt.json"),
    `${JSON.stringify(receipt, null, 2)}\n`,
  ),
])
console.log(
  `Wrote ${formats.length * cards.length} reference PNGs and SVGs to ${output}`,
)
