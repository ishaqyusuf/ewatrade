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
const display = openSync(
  resolve(repo, "apps/marketing/public/shop-v3/cal-sans.woff2"),
)
const sans = openSync(
  resolve(repo, "apps/dashboard/public/fonts/figtree-600.ttf"),
)
const { cards, referenceSources, workspace } = JSON.parse(
  await readFile(new URL("gallery-cards.json", artwork)),
)
const rawInput = process.argv[3] && resolve(process.argv[3])
const reviewFont = await readFile(
  resolve(repo, "apps/dashboard/public/fonts/figtree-600.ttf"),
)
const lockup = await readFile(
  resolve(brandDirectory, "ewatrade-logo-precision-rise-v1.svg"),
)
const mark = await readFile(
  resolve(brandDirectory, "ewatrade-mark-precision-rise-v1.svg"),
)

const colors = {
  ink: "#182420",
  green: "#17684F",
  paper: "#F2F6EF",
  lower: "#E2EFE3",
  edge: "#B8CEC0",
}

const iphone = {
  label: "App Store · iPhone",
  source: "iphone",
  note: "Light-mode handset references. The receipt records the source device for each card.",
  width: 1320,
  height: 2868,
  margin: 92,
  logoY: 98,
  logoWidth: 297,
  titleY: 362,
  titleSize: 134,
  leading: 130,
  screenY: 665,
  screenWidth: 1144,
  screenHeight: 2070,
  radius: 58,
}
const mediumWidth = 1206
const mediumScale = mediumWidth / iphone.width
const formats = [
  {
    id: "android",
    label: "Google Play · Android phone",
    source: "android",
    note: "Light-mode references. Cards without Android captures use labeled iPhone references.",
    width: 1080,
    height: 1920,
    margin: 72,
    logoY: 63,
    logoWidth: 239,
    titleY: 244,
    titleSize: 103,
    leading: 101,
    screenY: 458,
    screenWidth: 940,
    screenHeight: 1376,
    radius: 44,
  },
  {
    ...iphone,
    ...Object.fromEntries(
      Object.entries(iphone)
        .filter(([, value]) => typeof value === "number")
        .map(([key, value]) => [key, Math.round(value * mediumScale)]),
    ),
    id: "iphone-medium",
    label: "App Store · iPhone medium",
    width: mediumWidth,
    height: 2622,
  },
  {
    ...iphone,
    id: "iphone",
    label: "App Store · iPhone large",
  },
  {
    id: "ipad",
    label: "App Store · 13-inch iPad",
    source: "ipad",
    note: "Each caption names the capture device. Native iPad captures use the 13-inch layout directly.",
    width: 2064,
    height: 2752,
    margin: 134,
    logoY: 92,
    logoWidth: 368,
    titleY: 372,
    titleSize: 167,
    leading: 160,
    screenY: 695,
    screenWidth: 1796,
    screenHeight: 1930,
    radius: 65,
  },
]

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

function compose(format, card, crop, cropPng) {
  const { width, height, margin, radius, screenY } = format
  const scale = Math.min(
    format.screenWidth / crop.width,
    format.screenHeight / crop.height,
  )
  const screen = {
    width: Math.round(crop.width * scale),
    height: Math.round(crop.height * scale),
  }
  const x = Math.round((width - screen.width) / 2)
  const y = screenY + Math.round((format.screenHeight - screen.height) * 0.12)
  const screenRect = `x="${x}" y="${y}" width="${screen.width}" height="${screen.height}" rx="${radius}"`
  const maxLineWidth = width - margin * 2
  const titleSize = Math.min(
    format.titleSize,
    ...card.headline.map(
      (line) =>
        (maxLineWidth * display.unitsPerEm) / display.layout(line).advanceWidth,
    ),
  )
  const verticalBand = Math.round(height * 0.69)
  const brandGraphic = Math.round(width * (format.id === "ipad" ? 0.66 : 0.8))
  const headline = card.headline
    .map((line, index) =>
      outlinedText(
        line,
        display,
        titleSize,
        margin,
        format.titleY + format.leading * index,
        index === 0 ? colors.ink : colors.green,
      ),
    )
    .join("")

  return {
    screen: { ...screen, x, y },
    artwork: svg(
      width,
      height,
      `
      <title>${escapeXml(card.headline.join(" "))} · ${escapeXml(format.label)} reference</title>
      <defs>
        <clipPath id="capture"><rect ${screenRect}/></clipPath>
        <filter id="shadow" x="-15%" y="-10%" width="130%" height="125%">
          <feGaussianBlur stdDeviation="${Math.round(width * 0.018)}"/>
        </filter>
      </defs>
      <g id="backdrop">
        <rect width="${width}" height="${height}" fill="${colors.paper}"/>
        <path d="M0 ${verticalBand + Math.round(width * 0.22)} L${width} ${verticalBand} V${height} H0Z" fill="${colors.lower}"/>
        <g opacity=".075">${placeImage(mark, "image/svg+xml", width - brandGraphic * 0.69, height - brandGraphic * 0.82, brandGraphic, brandGraphic)}</g>
      </g>
      <g id="wordmark">${placeImage(lockup, "image/svg+xml", margin, format.logoY, format.logoWidth, (120 * format.logoWidth) / 548)}</g>
      <g id="headline">${headline}</g>
      <g id="native-capture">
        <rect ${screenRect} transform="translate(0 ${Math.round(width * 0.016)})" fill="${colors.green}" opacity=".17" filter="url(#shadow)"/>
        <g clip-path="url(#capture)">${placeImage(cropPng, "image/png", x, y, screen.width, screen.height)}</g>
        <rect ${screenRect} fill="none" stroke="${colors.edge}" stroke-width="${Math.round(width * 0.0023)}"/>
      </g>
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

async function writeFeatureGraphic() {
  const width = 1024
  const height = 500
  const tagline = "Come. Trade. Together."
  const fontSize = 31
  const taglineWidth =
    (display.layout(tagline).advanceWidth * fontSize) / display.unitsPerEm
  const altText =
    "ẸwáTrade logo with the tagline Come. Trade. Together. on a light green background."
  const source = svg(
    width,
    height,
    `
    <title>${escapeXml(altText)}</title>
    <rect width="${width}" height="${height}" fill="${colors.paper}"/>
    <path d="M0 444 1024 220V500H0Z" fill="${colors.lower}"/>
    <g opacity=".07">${placeImage(mark, "image/svg+xml", 695, 155, 432, 432)}</g>
    <g id="wordmark">${placeImage(lockup, "image/svg+xml", 272, 174, 480, (120 * 480) / 548)}</g>
    <g id="tagline">${outlinedText(tagline, display, fontSize, (width - taglineWidth) / 2, 327, colors.green)}</g>
  `,
  )
  return {
    ...(await exportArtwork("play-feature-graphic", source, width, height)),
    width,
    height,
    altText,
  }
}

await mkdir(resolve(output, "raw"), { recursive: true })
const captures = new Map()
for (const card of cards) {
  for (const record of Object.values(card.captures)) {
    const reference = referenceSources[record.source]
    const directory = rawInput || resolve(repo, reference.archive)
    const source = await readFile(resolve(directory, record.file))
    if (sha256(source) !== record.sha256) {
      throw new Error(`Unexpected capture bytes for ${record.file}`)
    }
    await writeFile(resolve(output, "raw", record.file), source)
    captures.set(
      record.file,
      await sharp(source).extract(record.crop).png().toBuffer(),
    )
  }
}

const groups = await Promise.all(
  formats.map(async (format) => {
    const entries = await Promise.all(
      cards.map(async (card) => {
        const capture =
          card.captures[format.source] ??
          card.captures.iphone ??
          card.captures.android
        const {
          file,
          crop,
          source: captureSource,
          sha256: captureSha256,
        } = capture
        const reference = referenceSources[captureSource]
        const name = `${format.id}-${card.id}-reference`
        const rawCrop = captures.get(file)
        const { artwork: source, screen } = compose(format, card, crop, rawCrop)
        // Sample the real app pixels once at their final size. Keep the
        // original crop in the editable SVG.
        const sampled = await sharp(rawCrop)
          .resize(screen.width, screen.height, {
            fit: "fill",
            kernel: "lanczos3",
          })
          .png()
          .toBuffer()
        const rasterSource = source.replace(
          dataUrl(rawCrop, "image/png"),
          dataUrl(sampled, "image/png"),
        )
        return {
          ...(await exportArtwork(
            name,
            source,
            format.width,
            format.height,
            rasterSource,
          )),
          capture: `raw/${file}`,
          captureSource,
          capturePlatform: reference.platform,
          captureLabel: `${reference.device} · ${reference.app}`,
          captureSha256,
          crop,
          visibleScreen: screen,
          headline: card.headline.join(" "),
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
  workspace,
  referenceSources,
  featureGraphic: await writeFeatureGraphic(),
  platforms: groups.map(({ format, entries }) => ({
    id: format.id,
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
