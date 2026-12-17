import { readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { nativeIconBackground } from "./brand/native-icon-background.mjs"

const sharp = createRequire(import.meta.url)(
  process.env.BRAND_SHARP_MODULE || "sharp",
)
const master = (file) =>
  readFile(
    new URL(`../../marketing/public/lagoon/${file}.svg`, import.meta.url),
  )
const save = (file, data) =>
  writeFile(new URL(`../assets/${file}.png`, import.meta.url), data)
const raster = (svg, width) =>
  sharp(svg, { density: 384 }).resize({ width }).png().toBuffer()

const light = await master("favicon-light")
const dark = await master("favicon-dark")
// Keep the mark legible on the blue native splash and patterned build icons.
const reversed = Buffer.from(dark.toString().replace("#b8bfff", "#f5f3ff"))
await save("images/lagoon-favicon", await raster(light, 64))
const lettering = await readFile(
  new URL(
    "../../marketing/public/brand/ewatrade-wordmark-precision-rise-v1.svg",
    import.meta.url,
  ),
  "utf8",
)
for (const mode of ["light", "dark"]) {
  const logo = await master(`lockup-${mode}`)
  const suffix = mode === "dark" ? "-reverse" : ""
  await save(`brand/lagoon-logo${suffix}`, await raster(logo, 1644))
  const wordmark = Buffer.from(
    lettering.replaceAll("#182420", mode === "dark" ? "#f5f3ff" : "#131938"),
  )
  await save(`brand/lagoon-wordmark${suffix}`, await raster(wordmark, 1200))
}

for (const variant of ["", "dev", "preview"]) {
  const stem = `icons/${variant ? `${variant}-` : ""}lagoon-`
  for (const mode of ["light", "dark"]) {
    const mark = variant ? reversed : mode === "dark" ? dark : light
    const layers = [{ input: await raster(mark, 584), left: 220, top: 204 }]
    if (variant) {
      const badge = await readFile(
        new URL(`./brand/badge-${variant}.svg`, import.meta.url),
      )
      const { data, info } = await sharp(badge, { density: 384 })
        .resize({ height: 40 })
        .png()
        .toBuffer({ resolveWithObject: true })
      layers.push({
        input: data,
        left: Math.round((1024 - info.width) / 2),
        top: 797,
      })
    }
    const canvas = variant
      ? nativeIconBackground(variant, mode)
      : {
          create: {
            width: 1024,
            height: 1024,
            channels: 3,
            background: mode === "light" ? "#F4F7FF" : "#10132b",
          },
        }
    const icon = await sharp(
      canvas.input ?? canvas,
      canvas.raw ? { raw: canvas.raw } : undefined,
    )
      .composite(layers)
      .removeAlpha()
      .png()
      .toBuffer()
    await save(`${stem}ios-${mode}`, icon)
    if (mode === "light") await save(`${stem}loading-icon`, icon)
    await save(
      `${stem}splash-logo${mode === "dark" ? "-dark" : ""}`,
      await raster(reversed, 640),
    )
  }
  const adaptive = await sharp({
    create: { width: 1024, height: 1024, channels: 4, background: "#00000000" },
  })
    .composite([
      {
        input: await raster(variant ? reversed : light, 552),
        left: 236,
        top: 236,
      },
    ])
    .png()
    .toBuffer()
  await save(`${stem}adaptive-icon`, adaptive)
}
