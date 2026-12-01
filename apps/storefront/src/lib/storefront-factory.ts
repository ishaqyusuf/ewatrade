import {
  countPublicStorefrontOfferings,
  loadLiveStorefrontForHost,
  loadPublicStorefrontPinnedItems,
  type loadStorefrontContextForHost,
  loadStorefrontResourcesForContext,
} from "@ewatrade/db/queries"
import { storefrontActionSchema } from "@ewatrade/storefront-contracts/actions"
import {
  readStorefrontFeatureConfig,
  storefrontCommerceAvailability,
} from "@ewatrade/storefront-contracts/features"
import { publicLowStockCountsEnabled } from "@ewatrade/storefront-contracts/orders"
import { catalogQuerySchema } from "@ewatrade/storefront-contracts/resources"
import {
  itemWhatsAppUrl,
  serviceRequestUrl,
} from "@ewatrade/storefront-runtime/links"
import { publicStorefrontResources } from "@ewatrade/storefront-runtime/projection"
import {
  handleStorefrontAction,
  loadStorefront,
} from "@ewatrade/storefront-runtime/server"
import {
  pinnedCatalogItemIds,
  templateRegistry,
} from "@ewatrade/storefront-templates"
import {
  buildCustomerChatEntryUrl,
  resolveCustomerChatOrigin,
} from "@ewatrade/utils"
import { cache } from "react"
import {
  withLocalQaPinnedPhotos,
  withLocalQaStorefrontPhotos,
} from "./local-qa-storefront-photos"
import { storefrontOtpAdapter } from "./storefront-commerce"

type Db = Parameters<typeof loadLiveStorefrontForHost>[0]
/** Pins loaded beside the listing; a release naming more reads them after it. */
const EARLY_PIN_LIMIT = 64
// Presentation facts only, shared by shell/page/metadata in one render request.
const loadOfferingCounts = cache(
  (db: Db, tenantId: string, storeId: string, storefrontItems: number | null) =>
    countPublicStorefrontOfferings(db, { tenantId, storeId, storefrontItems }),
)
type PageSelection = {
  pageKey?: string
  context?: Awaited<ReturnType<typeof loadStorefrontContextForHost>>
  catalog?: "none" | "detail"
}

/** Request-local only. Scope comes from verified Host → Site → its active release. */
function factoryDependencies(
  db: Db,
  host: string,
  query: unknown,
  selection: PageSelection = {},
) {
  const checkedQuery = catalogQuerySchema.safeParse(query)
  const parsed = checkedQuery.success ? checkedQuery.data : {}
  const source =
    "context" in selection
      ? selection.context
        ? loadStorefrontResourcesForContext(
            db,
            selection.context,
            parsed.after,
            parsed,
            { catalog: selection.catalog },
          )
        : Promise.resolve(null)
      : loadLiveStorefrontForHost(db, host, parsed.after, parsed, {
          catalog: selection.catalog,
        })
  // Pins depend on the release and business only, so with a resolved context
  // they load beside the listing; page items are dropped from them afterwards.
  const context = "context" in selection ? selection.context : null
  const earlyPinIds = context
    ? pinnedCatalogItemIds(
        context.site.release.composition as Parameters<
          typeof pinnedCatalogItemIds
        >[0],
        selection.pageKey,
      )
    : []
  const earlyPins =
    context && earlyPinIds.length && earlyPinIds.length <= EARLY_PIN_LIMIT
      ? loadPublicStorefrontPinnedItems(db, {
          tenantId: context.site.release.tenantId,
          store: {
            id: context.site.storeId,
            currencyCode: context.business.store.currencyCode,
          },
          ids: earlyPinIds,
          storefrontItems: context.business.plan.limits.storefrontItems,
          projection: {
            lowStockCounts: publicLowStockCountsEnabled(
              context.site.release.composition,
            ),
          },
          limit: EARLY_PIN_LIMIT,
        })
      : null
  earlyPins?.catch(() => undefined)
  const current = source.then(async (value) => {
    if (!value) return null
    // Both loaders use the current host context, which validates publication
    // scope, the composition digest and its template pin before any projection.
    const storefront = await withLocalQaStorefrontPhotos(value.storefront, host)
    return storefront ? { ...value, storefront } : null
  })
  return {
    registry: templateRegistry,
    current,
    resolveSite: async () => {
      const value = await current
      if (!value) return null
      const { site, storefront } = value
      return {
        scope: {
          tenantId: site.release.tenantId,
          siteId: site.siteId,
          storeId: site.storeId,
          releaseId: site.release.id,
          mode: storefront.isQaPreview
            ? ("preview" as const)
            : ("live" as const),
          locale: "en-NG",
          currencyCode: storefront.currencyCode,
        },
        composition: site.release.composition,
      }
    },
    loadResources: async () => {
      const value = await current
      if (!value) throw new Error("Storefront is unavailable.")
      const store = value.storefront as typeof value.storefront & {
        customerRequestsAllowed?: boolean
        hasBusinessContact?: boolean
        storefrontItems?: number | null
      }
      const features = readStorefrontFeatureConfig(
        value.site.release.composition,
      )
      const adaptive =
        !!features &&
        (features.accounts.enabled ||
          features.orders.enabled ||
          (value.site.release.composition as { schemaVersion?: unknown })
            .schemaVersion === 2)
      const counts = adaptive
        ? loadOfferingCounts(
            db,
            value.site.release.tenantId,
            value.site.storeId,
            store.storefrontItems ?? null,
          )
        : Promise.resolve(undefined)
      // Only compositions with catalog-items fields pin; others make no extra read.
      const pins = pinnedCatalogItemIds(
        value.site.release.composition as Parameters<
          typeof pinnedCatalogItemIds
        >[0],
        selection.pageKey,
      ).filter((id) => !value.storefront.items.some((item) => item.id === id))
      // Exact low-stock counts only for an explicit opt-in in the active release.
      const lowStockCounts = publicLowStockCountsEnabled(
        value.site.release.composition,
      )
      // Same IDs, order and cap as reading only the remaining pins.
      const remaining = new Set(
        pins.filter((id) => /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 32),
      )
      const pinned = pins.length
        ? withLocalQaPinnedPhotos(
            value.storefront,
            host,
            earlyPins &&
              value.site.release.composition ===
                context?.site.release.composition &&
              value.site.storeId === context.site.storeId
              ? (await earlyPins).filter((item) => remaining.has(item.id))
              : await loadPublicStorefrontPinnedItems(db, {
                  tenantId: value.site.release.tenantId,
                  store: {
                    id: value.site.storeId,
                    currencyCode: value.storefront.currencyCode,
                  },
                  ids: pins,
                  storefrontItems: store.storefrontItems ?? null,
                  projection: { lowStockCounts },
                }),
          )
        : Promise.resolve([])
      const [offeringCounts, pinnedItems] = await Promise.all([counts, pinned])
      // Presentation hints only; every write re-derives these facts on the server.
      const otp =
        features?.accounts.enabled && store.customerRequestsAllowed
          ? storefrontOtpAdapter({ qaTenant: Boolean(store.isQaPreview) })
          : null
      return publicStorefrontResources(
        {
          ...value.storefront,
          ...(offeringCounts ? { offeringCounts } : {}),
          ...(pinnedItems.length ? { pinnedItems } : {}),
          ...(features
            ? {
                commerce: storefrontCommerceAvailability(features, {
                  requestsEntitled: Boolean(store.customerRequestsAllowed),
                  products: offeringCounts?.products ?? 0,
                  channels: otp?.channels ?? [],
                  hasContact: Boolean(store.hasBusinessContact),
                }),
              }
            : {}),
        },
        { lowStockCounts },
      )
    },
  }
}

/** Prepared route adapter; publication, not schema creation, activates a Store. */
export async function loadFactoryStorefront(
  db: Db,
  host: string,
  query: unknown = {},
  selection: PageSelection = {},
) {
  const deps = factoryDependencies(db, host, query, selection)
  const load = await loadStorefront(deps, query)
  return { load, storefront: (await deps.current)?.storefront ?? null }
}

/** Re-reads exact public eligibility on every invocation; this only returns safe links. */
export async function handleFactoryStorefrontAction(
  db: Db,
  host: string,
  input: unknown,
) {
  const action = storefrontActionSchema.parse(input)
  const deps = factoryDependencies(
    db,
    host,
    "itemId" in action ? { item: action.itemId } : {},
  )
  const live = async (requested: typeof action) => {
    const value = await deps.current
    const unavailable = {
      status: "unavailable" as const,
      message: "This is not available right now.",
    }
    if (!value) return unavailable
    const store = value.storefront
    const origin = resolveCustomerChatOrigin({
      chatUrl: process.env.NEXT_PUBLIC_CHAT_URL ?? process.env.CHAT_URL,
      storefrontUrl:
        process.env.NEXT_PUBLIC_STOREFRONT_URL ?? process.env.STOREFRONT_URL,
    })
    if (requested.type === "openConversation") {
      return store.chatToken
        ? {
            status: "navigate" as const,
            href: buildCustomerChatEntryUrl({
              origin,
              publicToken: store.chatToken,
            }),
          }
        : unavailable
    }
    const item =
      store.highlightedItem?.id === requested.itemId
        ? store.highlightedItem
        : store.items.find((entry) => entry.id === requested.itemId)
    if (!item) return unavailable
    if (requested.type === "openItem") {
      return {
        status: "navigate" as const,
        href: `?item=${encodeURIComponent(item.id)}`,
      }
    }
    if (requested.type === "openServiceRequest") {
      const href = serviceRequestUrl(
        `https://${host}`,
        store.serviceRequestEntry,
        item,
        requested.offeringId,
        requested.offeringIds,
      )
      return href &&
        JSON.stringify(
          new URL(href).searchParams.getAll("serviceOfferingId"),
        ) === JSON.stringify(requested.offeringIds ?? [requested.offeringId])
        ? { status: "navigate" as const, href }
        : unavailable
    }
    const page = new URL(`https://${host}/`)
    page.searchParams.set("item", item.id)
    const href = itemWhatsAppUrl(
      store.whatsAppPhone,
      item,
      page.toString(),
      requested.optionIds,
    )
    return href ? { status: "navigate" as const, href } : unavailable
  }
  // A local/Preview QA store renders in preview mode, yet its own request
  // intake is live test data (like its checkout). Opening that page sends
  // nothing, so it is allowed; WhatsApp and chat stay preview-only.
  if (
    action.type === "openServiceRequest" &&
    (await deps.current)?.storefront.isQaPreview
  )
    return live(action)
  return handleStorefrontAction({ ...deps, live }, action)
}
