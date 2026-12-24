"use client"

import { readStorefrontFeatureConfig } from "@ewatrade/storefront-contracts/features"
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { CSSProperties } from "react"
import type {
  StorefrontDetails,
  StorefrontFeaturePresentation,
} from "../feature-theme"
import type { StorefrontClientSnapshot } from "../server"
import {
  type BagLine,
  type BagState,
  type StorefrontCommerceAdapter,
  type StorefrontCustomerView,
  addBagLine,
  readBag,
  storefrontMode,
  writeBag,
} from "./model"
import { useCommerceNavigation } from "./navigation"
import { previewCommerceAdapter } from "./preview"

export type StorefrontCheckoutFailureCode =
  | "validation"
  | "unavailable"
  | "price_changed"
  | "stock"
  | "rejected"

export type StorefrontCommerceObservation =
  | { type: "cart_opened"; itemCount: number }
  | {
      type: "cart_item_added"
      offeringId: string
      catalogItemId: string
      itemCount: number
      lines: BagLine[]
    }
  | {
      type: "cart_quantity_changed"
      offeringId: string
      catalogItemId: string
      direction: "increase" | "decrease"
      itemCount: number
      lines: BagLine[]
    }
  | {
      type: "cart_item_removed"
      offeringId: string
      catalogItemId: string
      itemCount: number
      lines: BagLine[]
    }
  | { type: "cart_cleared"; previousItemCount: number }
  | { type: "cart_restored"; itemCount: number; lines: BagLine[] }
  | { type: "checkout_started"; itemCount: number; lines: BagLine[] }
  | { type: "checkout_left"; itemCount: number; lines: BagLine[] }
  | {
      type: "checkout_failed"
      status: StorefrontCheckoutFailureCode
      itemCount: number
    }
  | {
      type: "order_request_submitted"
      clientRequestId: string
      itemCount: number
    }

export type StorefrontCommerceContext = {
  snapshot: StorefrontClientSnapshot
  themeStyle: CSSProperties
  adapter: StorefrontCommerceAdapter
  customer: StorefrontCustomerView
  header: StorefrontDetails
  facts: ReturnType<typeof storefrontMode>
  /** Product ordering is live (server re-checks on every write). */
  ordering: boolean
  accounts: boolean
  /** Studio/editor preview: links stay inert and nothing is written. */
  preview: boolean
  bag: BagState
  bagReady: boolean
  addToBag(line: BagLine): string | null
  setQuantity(offeringId: string, quantity: string): void
  updateLine(offeringId: string, patch: Partial<BagLine>): void
  removeLine(offeringId: string): void
  clearBag(): void
  clearBagSilently?(): void
  observeCheckout?(
    event: Extract<
      StorefrontCommerceObservation,
      {
        type:
          | "checkout_started"
          | "checkout_left"
          | "checkout_failed"
          | "order_request_submitted"
      }
    >,
  ): void
  bagOpen: boolean
  setBagOpen(open: boolean): void
  openItem(itemId: string): void
  href(path: string): string
  navigate(
    path: string,
    options?: { replace?: boolean; refresh?: boolean },
  ): void
  refresh(): void
  refreshing: boolean
}

const Context = createContext<StorefrontCommerceContext | null>(null)

export function useOptionalStorefrontCommerce() {
  return useContext(Context)
}

export function useStorefrontCommerce() {
  const value = useContext(Context)
  if (!value) throw new Error("Storefront commerce context is missing.")
  return value
}

/** Route data changes independently of the shell's persistent bag state. */
export function StorefrontCommercePageProvider({
  snapshot,
  customer,
  children,
  presentation,
}: {
  snapshot: StorefrontClientSnapshot
  customer?: StorefrontCustomerView
  children: ReactNode
  presentation: StorefrontFeaturePresentation
}) {
  const parent = useStorefrontCommerce()
  const facts = storefrontMode({
    offeringCounts: snapshot.resources.catalog.offeringCounts,
    items: snapshot.resources.catalog.items,
  })
  const value: StorefrontCommerceContext = {
    ...parent,
    snapshot,
    customer: customer ?? null,
    facts,
    header: presentation.details,
    themeStyle: presentation.style,
    ordering:
      facts.products > 0 &&
      !!snapshot.resources.commerce?.orderRequests.available,
    accounts:
      !!snapshot.resources.commerce?.customerAccounts.available &&
      presentation.details.showLogin,
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

function distinctProductCount(lines: BagLine[]) {
  return new Set(lines.map((line) => line.itemId)).size
}

function safeStorage() {
  try {
    const storage = window.localStorage
    const probe = "ewatrade.storefront.probe"
    storage.setItem(probe, "1")
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

export function StorefrontCommerceProvider({
  snapshot,
  adapter,
  customer,
  preview,
  onPageChange,
  onOpenItem,
  onObserve,
  children,
  presentation,
  receiptRoute = false,
}: {
  snapshot: StorefrontClientSnapshot
  /**
   * A guest receipt page: its token was verified on the server, and its own
   * actions (reply, withdraw, I've paid) must stay live even when the page
   * loads no catalog flags (e.g. a services-only store).
   */
  receiptRoute?: boolean
  adapter?: StorefrontCommerceAdapter
  customer?: StorefrontCustomerView
  preview: boolean
  onPageChange?: (key: string) => void
  onOpenItem?: (itemId: string) => void
  onObserve?: (observation: StorefrontCommerceObservation) => void
  children: ReactNode
  presentation: StorefrontFeaturePresentation
}) {
  const navigation = useCommerceNavigation()
  const commerce = snapshot.resources.commerce
  // The host's server-derived flags decide; QA data writes only under local QA
  // preview admission. Studio previews never get a live adapter.
  const live =
    !preview &&
    !!adapter &&
    Boolean(
      commerce?.orderRequests.available ||
        commerce?.customerAccounts.available ||
        snapshot.resources.contact.serviceRequestEntry ||
        (receiptRoute && commerce),
    )
  const effectiveAdapter = live && adapter ? adapter : previewCommerceAdapter
  const facts = storefrontMode({
    offeringCounts: snapshot.resources.catalog.offeringCounts,
    items: snapshot.resources.catalog.items,
  })
  const config = readStorefrontFeatureConfig(snapshot.composition)
  const ordering =
    facts.products > 0 &&
    (preview
      ? !!config?.orders.enabled && config.orders.fulfilment.length > 0
      : !!commerce?.orderRequests.available)
  const accounts =
    !preview &&
    !!commerce?.customerAccounts.available &&
    presentation.details.showLogin
  // Bag is scoped to one business; the slug comes from the verified load.
  const scope = snapshot.resources.business.slug || "storefront"
  const storage = useRef<Storage | null>(null)
  const [bag, setBag] = useState<BagState>({
    lines: [],
    persistence: "storage",
    recovered: false,
  })
  const [bagReady, setBagReady] = useState(false)
  const [bagOpen, setBagOpen] = useState(false)
  const emitObserve = useCallback(
    (observation: StorefrontCommerceObservation) => {
      if (preview || !onObserve) return
      try {
        onObserve(observation)
      } catch {
        // Telemetry must never break shopping state.
      }
    },
    [preview, onObserve],
  )

  useEffect(() => {
    if (preview) {
      setBag({ lines: [], persistence: "memory", recovered: false })
      setBagReady(true)
      return
    }
    storage.current = safeStorage()
    const initial = readBag(storage.current, scope)
    setBag(initial)
    setBagReady(true)
    if (initial.lines.length > 0) {
      emitObserve({
        type: "cart_restored",
        itemCount: distinctProductCount(initial.lines),
        lines: initial.lines,
      })
    }
    const sync = (event: StorageEvent) => {
      if (event.key?.endsWith(`:${scope}`))
        setBag(readBag(storage.current, scope))
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [scope, preview, emitObserve])
  const commit = useCallback(
    (lines: BagLine[]) => {
      const persistence = preview
        ? "memory"
        : writeBag(storage.current, scope, lines)
      setBag((current) => ({ ...current, lines, persistence }))
    },
    [scope, preview],
  )
  const addToBag = useCallback(
    (line: BagLine) => {
      try {
        const nextLines = addBagLine(bag.lines, line)
        commit(nextLines)
        emitObserve({
          type: "cart_item_added",
          offeringId: line.offeringId,
          catalogItemId: line.itemId,
          itemCount: distinctProductCount(nextLines),
          lines: nextLines,
        })
        return null
      } catch (error) {
        return error instanceof Error ? error.message : "Couldn't add this."
      }
    },
    [bag.lines, commit, emitObserve],
  )
  const handleSetBagOpen = useCallback(
    (open: boolean) => {
      setBagOpen((prev) => {
        if (!prev && open) {
          emitObserve({
            type: "cart_opened",
            itemCount: distinctProductCount(bag.lines),
          })
        }
        return open
      })
    },
    [bag.lines, emitObserve],
  )
  const value = useMemo<StorefrontCommerceContext>(
    () => ({
      snapshot,
      themeStyle: presentation.style,
      adapter: effectiveAdapter,
      customer: customer ?? null,
      header: presentation.details,
      facts,
      ordering,
      accounts,
      preview,
      bag,
      bagReady,
      addToBag,
      setQuantity: (offeringId, quantity) => {
        const current = bag.lines.find((line) => line.offeringId === offeringId)
        if (!current) return
        const trimmed = quantity.trim()
        const numeric = Number(trimmed)
        if (trimmed === "0" || numeric === 0) {
          const nextLines = bag.lines.filter(
            (line) => line.offeringId !== offeringId,
          )
          commit(nextLines)
          emitObserve({
            type: "cart_item_removed",
            offeringId,
            catalogItemId: current.itemId,
            itemCount: distinctProductCount(nextLines),
            lines: nextLines,
          })
          return
        }
        const nextLines = bag.lines.map((line) =>
          line.offeringId === offeringId ? { ...line, quantity } : line,
        )
        commit(nextLines)
        const prevNumeric = Number(current.quantity)
        if (
          Number.isFinite(numeric) &&
          Number.isFinite(prevNumeric) &&
          numeric > 0 &&
          numeric !== prevNumeric
        ) {
          emitObserve({
            type: "cart_quantity_changed",
            offeringId,
            catalogItemId: current.itemId,
            direction: numeric > prevNumeric ? "increase" : "decrease",
            itemCount: distinctProductCount(nextLines),
            lines: nextLines,
          })
        }
      },
      updateLine: (offeringId, patch) =>
        commit(
          bag.lines.map((line) =>
            line.offeringId === offeringId ? { ...line, ...patch } : line,
          ),
        ),
      removeLine: (offeringId) => {
        const removed = bag.lines.find((line) => line.offeringId === offeringId)
        const nextLines = bag.lines.filter(
          (line) => line.offeringId !== offeringId,
        )
        commit(nextLines)
        if (removed) {
          emitObserve({
            type: "cart_item_removed",
            offeringId,
            catalogItemId: removed.itemId,
            itemCount: distinctProductCount(nextLines),
            lines: nextLines,
          })
        }
      },
      clearBag: () => {
        const previousCount = distinctProductCount(bag.lines)
        commit([])
        if (previousCount > 0) {
          emitObserve({
            type: "cart_cleared",
            previousItemCount: previousCount,
          })
        }
      },
      clearBagSilently: () => {
        commit([])
      },
      observeCheckout: emitObserve,
      bagOpen,
      setBagOpen: handleSetBagOpen,
      openItem: (itemId) => {
        if (preview) {
          onOpenItem?.(itemId)
          return
        }
        const url = new URL(window.location.href)
        url.searchParams.set("item", itemId)
        const path = `${url.pathname}${url.search}`
        if (navigation) navigation.navigate(path)
        else window.location.assign(path)
      },
      href: (path) => (preview ? "#" : path),
      refresh: () => navigation?.refresh(),
      refreshing: navigation?.pending ?? false,
      navigate: (path, options) => {
        if (preview) {
          const key = path.replace(/^\//, "").split("?")[0] || "home"
          onPageChange?.(key)
          return
        }
        if (navigation) navigation.navigate(path, options)
        else window.location.assign(path)
      },
    }),
    [
      snapshot,
      presentation,
      effectiveAdapter,
      customer,
      facts,
      ordering,
      accounts,
      preview,
      bag,
      bagReady,
      addToBag,
      commit,
      emitObserve,
      handleSetBagOpen,
      bagOpen,
      onPageChange,
      onOpenItem,
      navigation,
    ],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}
