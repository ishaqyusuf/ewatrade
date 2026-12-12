import { existsSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const MOBILE_DIR = resolve(new URL("..", import.meta.url).pathname)

const contracts = [
  {
    file: "src/components/mobile/appearances/classic/catalog-screen.tsx",
    markers: ["<CatalogAvatar", "item.avatar"],
  },
  {
    file: "src/components/mobile/catalog/catalog-avatar.tsx",
    markers: [
      "CatalogIllustrationPreview",
      "variant=thumbnail",
      'cachePolicy="memory-disk"',
      "recyclingKey={source.cacheKey ?? source.uri}",
      '"x-store-id"',
      "selected image unavailable",
    ],
  },
  {
    file: "src/app/_layout.tsx",
    markers: ['name="catalog-item/[catalogItemId]"'],
  },
  {
    file: "src/app/catalog-item/[catalogItemId].tsx",
    markers: ["CatalogItemScreen", "useLocalSearchParams"],
  },
  {
    file: "src/components/mobile/catalog/catalog-screen.tsx",
    forbiddenMarkers: [
      "CatalogItemOverview",
      "initialCatalogItemId",
      "selectedItemId",
    ],
    markers: [
      'pathname: "/catalog-item/[catalogItemId]"',
      "filterCatalogShelf",
      "ClassicCatalogChoices",
    ],
  },
  {
    file: "src/app/(admin-tabs)/catalog.tsx",
    forbiddenMarkers: ["useLocalSearchParams", "initialCatalogItemId"],
    markers: ["CatalogItemsContent", 'presentation="tab"'],
  },
  {
    file: "src/components/mobile/global-search/global-search-screen.tsx",
    markers: ['pathname: "/catalog-item/[catalogItemId]"'],
  },
  {
    file: "src/components/mobile/catalog-setup/use-catalog-setup.ts",
    markers: ["trpc.catalog.listItemsPage.pathFilter()", 'refetchType: "all"'],
  },
]

const failures = []

for (const contract of contracts) {
  const path = join(MOBILE_DIR, contract.file)
  if (!existsSync(path)) {
    failures.push(`${contract.file} is missing`)
    continue
  }

  const source = readFileSync(path, "utf8")
  for (const marker of contract.markers ?? []) {
    if (!source.includes(marker)) {
      failures.push(`${contract.file} is missing marker: ${marker}`)
    }
  }
  for (const marker of contract.forbiddenMarkers ?? []) {
    if (source.includes(marker)) {
      failures.push(`${contract.file} must not contain marker: ${marker}`)
    }
  }
}

if (failures.length > 0) {
  console.error("Catalog overview route check failed.")
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log("Catalog overview route check passed.")
