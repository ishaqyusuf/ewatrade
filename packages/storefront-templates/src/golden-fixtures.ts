import type { StorefrontComposition } from "../../storefront-contracts/src/manifest"
import type {
  PublicCatalogItem,
  StorefrontCapabilities,
  StorefrontCategory,
  StorefrontCommerceResource,
  StorefrontResources,
} from "../../storefront-contracts/src/resources"

/**
 * Golden storefront businesses: synthetic, realistic shapes that every flagship
 * template change is checked against (SSR invariants and the local screenshot
 * matrix). No tenant, database or provider values. Add a fixture for every
 * storefront bug that a real shape would have caught.
 */
export const GOLDEN_FIXTURE_NAMES = [
  "empty-catalog",
  "single-item",
  "free-plan-limit",
  "mixed-catalog",
  "large-catalog",
  "no-photos",
  "long-names",
  "services-only",
  "stock-and-variants",
  "light-brand",
  "dark-brand",
  "tiny-shop",
] as const
export type GoldenFixtureName = (typeof GOLDEN_FIXTURE_NAMES)[number]

export type GoldenFixture = {
  name: GoldenFixtureName
  /** What real shape this stands for. */
  purpose: string
  resources: StorefrontResources
  capabilities: StorefrontCapabilities
  /** Brand overrides applied on top of the template's default theme. */
  theme?: Partial<StorefrontComposition["theme"]>
}

/** Local photo paths the storefront app serves in development (`public/qa-fixtures`). */
export const GOLDEN_PHOTO_PATHS = [
  "/qa-fixtures/photo-1.svg",
  "/qa-fixtures/photo-2.svg",
  "/qa-fixtures/photo-3.svg",
  "/qa-fixtures/photo-4.svg",
  "/qa-fixtures/photo-5.svg",
  "/qa-fixtures/photo-6.svg",
] as const

const on = { available: true }
const off = (reason: string) => ({ available: false, reason })

const CATEGORIES: StorefrontCategory[] = [
  {
    id: "cat-fabrics",
    name: "Fabrics",
    subcategories: [
      { id: "sub-ankara", name: "Ankara" },
      { id: "sub-adire", name: "Adire" },
    ],
  },
  { id: "cat-bags", name: "Bags" },
  { id: "cat-shoes", name: "Shoes" },
  { id: "cat-tailoring", name: "Tailoring" },
]

const PRODUCT_NAMES = [
  "Ankara tote bag",
  "Adire silk scarf",
  "Kente table runner",
  "Leather slides",
  "Beaded clutch",
  "Aso-oke cap",
  "Batik throw pillow",
  "Raffia market basket",
]

type ItemInput = {
  id: string
  name: string
  kind?: "PRODUCT" | "SERVICE"
  priceMinor?: number | null
  isFromPrice?: boolean
  category?: StorefrontCategory | null
  photos?: number
  description?: string | null
  availability?: PublicCatalogItem["availability"]
  options?: PublicCatalogItem["options"]
}

function item(input: ItemInput): PublicCatalogItem {
  const photos = Array.from({ length: input.photos ?? 0 }, (_, index) => {
    const url =
      GOLDEN_PHOTO_PATHS[
        (Number(input.id.replace(/\D/g, "") || 0) + index) %
          GOLDEN_PHOTO_PATHS.length
      ] ?? GOLDEN_PHOTO_PATHS[0]
    return { id: `${input.id}-photo-${index}`, url, alt: input.name }
  })
  const category = input.category === undefined ? CATEGORIES[1] : input.category
  return {
    id: input.id,
    name: input.name,
    kind: input.kind ?? "PRODUCT",
    description: input.description ?? null,
    category: category ? { id: category.id, name: category.name } : null,
    illustrationId: "default",
    ...(photos[0] ? { photoUrl: photos[0].url, photos } : {}),
    currencyCode: "NGN",
    priceMinor: input.priceMinor === undefined ? 1_500_000 : input.priceMinor,
    isFromPrice: input.isFromPrice ?? false,
    availability: input.availability ?? null,
    options: input.options ?? [],
  }
}

function products(count: number, photos: (index: number) => number) {
  return Array.from({ length: count }, (_, index) =>
    item({
      id: `item-${index + 1}`,
      name:
        index < PRODUCT_NAMES.length
          ? (PRODUCT_NAMES[index] as string)
          : `${PRODUCT_NAMES[index % PRODUCT_NAMES.length]} no. ${index + 1}`,
      priceMinor: 250_000 + ((index * 137_500) % 4_000_000),
      category: CATEGORIES[index % CATEGORIES.length] ?? null,
      photos: photos(index),
    }),
  )
}

const productCommerce: StorefrontCommerceResource = {
  orderRequests: on,
  customerAccounts: { ...off("Not offered."), channels: [] },
  fulfilment: ["pickup", "delivery"],
  hasContact: true,
}

function retail(
  name: string,
  items: PublicCatalogItem[],
  overrides: Partial<StorefrontResources["catalog"]> = {},
  business: Partial<StorefrontResources["business"]> = {},
): StorefrontResources {
  const used = new Set(items.map((entry) => entry.category?.id))
  return {
    business: {
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      description:
        "Handmade fabrics, bags and accessories from Lagos. Pickup in Yaba or delivery across the city.",
      timezone: "Africa/Lagos",
      ...business,
    },
    catalog: {
      items,
      highlightedItem: null,
      categories: CATEGORIES.filter((category) => used.has(category.id)),
      category: null,
      nextCursor: null,
      hasHiddenItems: false,
      offeringCounts: {
        products: items.filter((entry) => entry.kind === "PRODUCT").length,
        services: items.filter((entry) => entry.kind === "SERVICE").length,
      },
      ...overrides,
    },
    contact: { chatToken: null, whatsAppPhone: "+2348000000000" },
    assets: {},
    commerce: productCommerce,
  }
}

const retailCapabilities: StorefrontCapabilities = {
  catalog: on,
  services: on,
  conversation: off("Chat is off."),
  whatsappEnquiry: on,
  serviceRequest: off("No service entry."),
}

const SERVICE_NAMES = [
  ["Wash and fold (per bag)", 450_000],
  ["Dry cleaning: suit", 650_000],
  ["Agbada steam press", 350_000],
  ["Duvet deep clean", 900_000],
  ["Same-day express", null],
] as const

function build(name: GoldenFixtureName): Omit<GoldenFixture, "name"> {
  switch (name) {
    case "empty-catalog":
      return {
        purpose: "A new business that published before adding anything.",
        resources: retail("Ada Fabrics", []),
        capabilities: retailCapabilities,
      }
    case "single-item":
      return {
        purpose: "One product with one photo.",
        resources: retail(
          "Ada Fabrics",
          products(1, () => 1),
        ),
        capabilities: retailCapabilities,
      }
    case "free-plan-limit":
      return {
        purpose: "Free plan: three items show, the rest are hidden.",
        resources: retail(
          "Ada Fabrics",
          products(3, () => 1),
          {
            hasHiddenItems: true,
          },
        ),
        capabilities: retailCapabilities,
      }
    case "mixed-catalog":
      return {
        purpose: "Forty items across categories, some with photos.",
        resources: retail(
          "Ada Fabrics",
          products(40, (index) => (index % 3 === 0 ? 0 : 1 + (index % 4))),
        ),
        capabilities: retailCapabilities,
      }
    case "large-catalog":
      return {
        purpose: "A full first page (50) with more to load.",
        resources: retail(
          "Ada Fabrics",
          products(50, () => 1),
          { nextCursor: "cursor-page-2" },
        ),
        capabilities: retailCapabilities,
      }
    case "no-photos":
      return {
        purpose: "Twelve items and no photos at all: illustrations only.",
        resources: retail(
          "Ada Fabrics",
          products(12, () => 0),
        ),
        capabilities: retailCapabilities,
      }
    case "long-names":
      return {
        purpose:
          "Long names, long description and Yoruba diacritics everywhere.",
        resources: retail(
          "Ẹ̀wà Àdìrẹ àti Aṣọ-Òkè Ìbílẹ̀ Ọ̀ṣọ́ Fabrics & Tailoring Collective",
          [
            item({
              id: "item-1",
              name: "Ìró àti Bùbá Aṣọ-Òkè tí a fi ọwọ́ hun — full set with gèlè, ìpèlé and matching fìlà",
              priceMinor: 18_500_000,
              photos: 2,
              description:
                "Hand-woven in Ìsẹ́yìn. Each set is made to order and takes about three weeks. Colours vary slightly from the photos.",
            }),
            item({
              id: "item-2",
              name: "Àdìrẹ Ẹlẹ́kọ indigo wrapper (two yards)",
              priceMinor: 2_250_000,
              photos: 1,
            }),
            item({
              id: "item-3",
              name: "Supercalifragilisticexpialidociouslylongunbrokenproductname",
              priceMinor: 99_999_900,
              photos: 0,
            }),
          ],
          {},
          {
            description:
              "Ẹ kú àbọ̀! We weave, dye and tailor traditional Yorùbá fabrics. Every piece is made by hand in our Ìbàdàn workshop, so please allow time for custom orders. We deliver nationwide and ship abroad on request.",
          },
        ),
        capabilities: retailCapabilities,
      }
    case "services-only":
      return {
        purpose: "A laundry: services only, one without a price.",
        resources: {
          ...retail(
            "FreshFold Laundry",
            SERVICE_NAMES.map(([serviceName, price], index) =>
              item({
                id: `service-${index + 1}`,
                name: serviceName,
                kind: "SERVICE",
                priceMinor: price,
                category: null,
                options: [
                  {
                    id: `service-${index + 1}-standard`,
                    name: "Standard",
                    priceMinor: price,
                    currencyCode: "NGN",
                    availability: null,
                    durationMinutes: 24 * 60,
                  },
                ],
              }),
            ),
            {},
            {
              description:
                "Pickup and delivery laundry in Lekki and Ajah. Same-day service before 10am.",
            },
          ),
          commerce: undefined,
          contact: {
            chatToken: null,
            whatsAppPhone: "+2348000000000",
            serviceRequestEntry: {
              formId: "form-1",
              offeringIds: SERVICE_NAMES.map(
                (_, index) => `service-${index + 1}-standard`,
              ),
            },
          },
        },
        capabilities: {
          ...retailCapabilities,
          serviceRequest: on,
        },
      }
    case "stock-and-variants":
      return {
        purpose: "Sizes and colours, low and sold-out stock, from-prices.",
        resources: retail("Ada Fabrics", [
          item({
            id: "item-1",
            name: "Leather slides",
            isFromPrice: true,
            priceMinor: 1_200_000,
            photos: 3,
            options: ["40", "41", "42", "43", "44", "45"].map(
              (size, index) => ({
                id: `slides-${size}`,
                name: `Size ${size}`,
                priceMinor: 1_200_000 + index * 50_000,
                currencyCode: "NGN",
                availability: null,
                stock:
                  index === 0
                    ? "out_of_stock"
                    : index === 1
                      ? "low_stock"
                      : "in_stock",
              }),
            ),
          }),
          item({
            id: "item-2",
            name: "Beaded clutch",
            availability: "OUT_OF_STOCK",
            photos: 1,
          }),
          item({
            id: "item-3",
            name: "Aso-oke cap",
            availability: "MADE_TO_ORDER",
            photos: 1,
          }),
          item({ id: "item-4", name: "Gift wrapping", priceMinor: 0 }),
        ]),
        capabilities: retailCapabilities,
      }
    case "light-brand":
      return {
        purpose: "A pale brand colour: buttons must stay readable.",
        resources: retail(
          "Ada Fabrics",
          products(8, () => 1),
        ),
        capabilities: retailCapabilities,
        theme: { accent: "#f5e663" },
      }
    case "dark-brand":
      return {
        purpose: "A very dark brand colour on a dark background.",
        resources: retail(
          "Ada Fabrics",
          products(8, () => 1),
        ),
        capabilities: retailCapabilities,
        theme: { accent: "#1a1033", background: "#101010" },
      }
    case "tiny-shop":
      return {
        purpose:
          "A Tiny store: three priced products, no photos, pickup only, WhatsApp.",
        resources: {
          ...retail(
            "Jawdah Feeds",
            TINY_SHOP.map(([itemName, price, unit], index) =>
              item({
                id: `item-${index + 1}`,
                name: itemName,
                priceMinor: price,
                category: null,
                options: [
                  {
                    id: `item-${index + 1}-each`,
                    name: "Standard",
                    priceMinor: price,
                    currencyCode: "NGN",
                    availability: null,
                    stock: "unknown",
                    ...(unit ? { unit: { label: unit, scale: 0 } } : {}),
                  },
                ],
              }),
            ),
            {},
            {
              description:
                "Fresh eggs, broilers and day-old chicks from our farm in Barnawa, Kaduna.",
            },
          ),
          commerce: { ...productCommerce, fulfilment: ["pickup"] },
        },
        capabilities: retailCapabilities,
        theme: { accent: "#1f5c3a" },
      }
  }
}

const TINY_SHOP = [
  ["Crate of eggs", 450_000, "crate"],
  ["Broiler chicken", 900_000, "bird"],
  ["Day-old chicks", 85_000, null],
] as const

export function goldenFixture(name: GoldenFixtureName): GoldenFixture {
  return { name, ...build(name) }
}

/** The fixture's brand applied to a template's default composition. */
export function withGoldenTheme(
  composition: StorefrontComposition,
  fixture: GoldenFixture,
): StorefrontComposition {
  return fixture.theme
    ? { ...composition, theme: { ...composition.theme, ...fixture.theme } }
    : composition
}
