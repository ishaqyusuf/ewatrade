"use client"

import {
  type ShopTab,
  formatShopMoney,
  itemsLabel,
  newClientId,
} from "@/lib/shop-web/core"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { AppIcon, BrowserIcon, Icon, WhatsAppIcon } from "./icons"
import { KeepOrdersSheet } from "./keep-orders"
import { errorText, shopCall } from "./shop-call"
import {
  GuestStartSheet,
  OpenAppLink,
  Sheet,
  ShopFooter,
  ShopTop,
  useEntryChoice,
  useShopDevice,
  useShopDownload,
} from "./shop-chrome"
import type { ShopCatalog, ShopOrderRow, ShopShopper, ShopView } from "./types"

const STATUS: Record<ShopOrderRow["status"], string> = {
  OPEN: "Open",
  SUBMITTED: "At the till",
  CANCELLED: "Cancelled",
}

function when(iso: string) {
  const date = new Date(iso)
  const today = new Date()
  const time = date.toLocaleTimeString("en-NG", {
    hour: "numeric",
    minute: "2-digit",
  })
  return date.toDateString() === today.toDateString()
    ? `Today, ${time}`
    : date.toLocaleDateString("en-NG", {
        weekday: "short",
        day: "numeric",
        month: "short",
      })
}

export function ShopHome({
  shop,
  tabs,
  tab,
  orders,
  shopper,
  catalog,
}: {
  shop: ShopView
  tabs: ShopTab[]
  tab: ShopTab | null
  orders: ShopOrderRow[]
  shopper: ShopShopper
  catalog: ShopCatalog | null
}) {
  const router = useRouter()
  const device = useShopDevice()
  const { choice, remember } = useEntryChoice()
  const download = useShopDownload(shop, device, () => remember("web"))
  const [guestSheet, setGuestSheet] = useState(false)
  const [keepSheet, setKeepSheet] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const base = `/s/${shop.token}`
  const phone = device ? device.platform !== "other" : false
  const showEntry = phone && choice === null && !download.open
  const chosenApp = phone && choice === "app" && !download.open
  const current = tab ?? tabs[0] ?? null

  const createOrder = async () => {
    setCreating(true)
    setError(null)
    try {
      const { order } = await shopCall<{ order: { id: string } }>(
        "orders.create",
        { businessId: shop.businessId, clientOrderId: newClientId() },
      )
      router.push(`${base}/orders/${order.id}?scan=1`)
    } catch (failure) {
      setCreating(false)
      if ((failure as { code?: string }).code === "SIGNED_OUT") {
        setGuestSheet(true)
        return
      }
      setError(errorText(failure))
    }
  }
  const onCreate = () => {
    if (!shopper.signedIn) setGuestSheet(true)
    else void createOrder()
  }
  const startDownload = () => {
    if (choice === null) remember("app")
    download.start()
  }

  const right = (
    <>
      {phone && choice === "web" ? (
        <OpenAppLink onOpen={startDownload} />
      ) : null}
      {shop.storefrontUrl ? (
        <a
          className="ib"
          href={`${shop.storefrontUrl}/checkout`}
          aria-label="Cart"
        >
          <Icon name="cart" />
        </a>
      ) : null}
    </>
  )

  if (chosenApp)
    return (
      <>
        <ShopTop shop={shop} />
        <section className="opening wrap">
          <AppIcon />
          <h2>Open the ẸwáTrade app</h2>
          <p>You chose to shop {shop.name} in the app.</p>
          <div className="stack">
            {shop.appUrl ? (
              <a className="btn pri full" href={shop.appUrl}>
                Open the app
              </a>
            ) : null}
            <button type="button" className="btn full" onClick={download.start}>
              <Icon name="download" />
              Download the app
            </button>
            <button
              type="button"
              className="btn ghost full"
              onClick={() => remember("web")}
            >
              Continue on the web
            </button>
          </div>
        </section>
        {download.sheet}
      </>
    )

  return (
    <>
      <ShopTop shop={shop} right={right} />
      {device?.platform === "other" && shop.inStore ? (
        <div className="deskstrip">
          <div className="wrap">
            <Icon name="scan" />
            <span>
              <b>In the shop?</b> Scan the shop’s code with your phone to scan
              items as you go.
            </span>
          </div>
        </div>
      ) : null}
      <main className="sw-main">
        <section className="ident wrap">
          <h1>{shop.name}</h1>
          {shop.place ? <p>{shop.place}</p> : null}
        </section>

        {current === null ? (
          <NotAvailable shop={shop} />
        ) : (
          <>
            {tabs.length > 1 ? (
              <nav className="tabs wrap" aria-label="Ways to shop">
                <Link
                  href={`${base}?tab=instore`}
                  replace
                  scroll={false}
                  aria-current={current === "instore" ? "page" : undefined}
                >
                  In the shop
                </Link>
                <Link
                  href={`${base}?tab=online`}
                  replace
                  scroll={false}
                  aria-current={current === "online" ? "page" : undefined}
                >
                  Order online
                </Link>
              </nav>
            ) : null}
            {current === "instore" ? (
              <section className="sec">
                <h2 className="sh">
                  <span>Your orders</span>
                </h2>
                {orders.length ? (
                  <ul className="rows">
                    {orders.map((order) => (
                      <li key={order.id}>
                        <Link
                          className="row"
                          href={`${base}/orders/${order.id}`}
                        >
                          <span className="rt">
                            <b>Order {order.number}</b>
                            <small>
                              {STATUS[order.status]} ·{" "}
                              {itemsLabel(order.itemCount)} ·{" "}
                              {when(order.createdAt)}
                            </small>
                          </span>
                          <span className="amt">
                            {formatShopMoney(
                              order.pricedTotalMinor,
                              shop.currencyCode,
                            )}
                            {order.missingPriceLineCount ? "+" : ""}
                          </span>
                          <Icon name="chevR" className="chev" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="quiet">No orders here yet.</p>
                )}
                {device?.platform === "other" ? (
                  <p className="quiet">
                    In-store orders use your phone’s camera. Scan the shop’s
                    code with your phone.
                  </p>
                ) : (
                  <button
                    type="button"
                    className="btn pri full"
                    disabled={creating}
                    onClick={onCreate}
                  >
                    <Icon name="scan" />
                    {creating ? "Creating order…" : "Create order"}
                  </button>
                )}
                {error ? <p className="err">{error}</p> : null}
                {orders.length && !shopper.secured ? (
                  <button
                    type="button"
                    className="row save"
                    onClick={() => setKeepSheet(true)}
                  >
                    <Icon name="shield" />
                    <span className="rt">
                      <b>Keep your orders</b>
                      <small>Save them to your phone number or email</small>
                    </span>
                    <Icon name="chevR" className="chev" />
                  </button>
                ) : orders.length ? null : (
                  <ol className="steps">
                    <li>
                      <b>1</b>
                      <span>Scan items with your camera as you pick them</span>
                    </li>
                    <li>
                      <b>2</b>
                      <span>
                        Tap <b>Pay at the till</b>
                      </span>
                    </li>
                    <li>
                      <b>3</b>
                      <span>The cashier scans your order, you pay</span>
                    </li>
                  </ol>
                )}
              </section>
            ) : catalog && shop.storefrontUrl ? (
              <OnlineCatalog
                shop={shop}
                catalog={catalog}
                base={`${base}?tab=online`}
              />
            ) : null}
          </>
        )}
      </main>
      <ShopFooter shop={shop} />

      {showEntry && device ? (
        <Sheet label={`See ${shop.name} in`} onClose={() => remember("web")}>
          <h3>See {shop.name} in…</h3>
          <ul className="rows">
            <li className="row">
              <AppIcon />
              <span className="rt">
                <b>ẸwáTrade app</b>
                <small>Free · scan and keep your orders</small>
              </span>
              <button
                type="button"
                className="btn pri sm"
                onClick={startDownload}
              >
                Download
              </button>
            </li>
            <li className="row">
              <BrowserIcon android={device.platform === "android"} />
              <span className="rt">
                <b>{device.platform === "android" ? "Chrome" : "Safari"}</b>
                <small>Continue on the web</small>
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={() => remember("web")}
              >
                Continue
              </button>
            </li>
          </ul>
        </Sheet>
      ) : null}
      {download.sheet}
      {guestSheet ? (
        <GuestStartSheet
          shop={shop}
          onClose={() => setGuestSheet(false)}
          onStarted={() => {
            setGuestSheet(false)
            void createOrder()
          }}
        />
      ) : null}
      {keepSheet ? (
        <KeepOrdersSheet
          shop={shop}
          onClose={() => setKeepSheet(false)}
          onSaved={() => router.refresh()}
        />
      ) : null}
    </>
  )
}

function OnlineCatalog({
  shop,
  catalog,
  base,
}: {
  shop: ShopView
  catalog: ShopCatalog
  base: string
}) {
  const href = (category: string | null) =>
    category ? `${base}&category=${encodeURIComponent(category)}` : base
  return (
    <section className="sec">
      <form className="search" action={`/s/${shop.token}`}>
        <Icon name="search" />
        <input type="hidden" name="tab" value="online" />
        <input
          name="q"
          defaultValue={catalog.q}
          placeholder={`Search ${shop.name}`}
          aria-label="Search"
          enterKeyHint="search"
        />
        {catalog.q ? (
          <Link className="ib" href={base} aria-label="Clear">
            <Icon name="x" />
          </Link>
        ) : null}
      </form>
      {!catalog.q && catalog.categories.length ? (
        <nav className="chips" aria-label="Categories">
          <Link
            href={href(null)}
            scroll={false}
            aria-current={catalog.category === null ? "true" : undefined}
          >
            All
          </Link>
          {catalog.categories.map((category) => (
            <Link
              key={category.id}
              href={href(category.id)}
              scroll={false}
              aria-current={
                catalog.category === category.id ? "true" : undefined
              }
            >
              {category.name}
            </Link>
          ))}
        </nav>
      ) : null}
      {catalog.items.length ? (
        <div className="grid">
          {catalog.items.map((item) => (
            <a key={item.id} className="pi" href={item.href}>
              <ItemTile name={item.name} photoUrl={item.photoUrl} />
              <b>{item.name}</b>
              <span className="price">
                {item.priceMinor === null
                  ? "Ask for the price"
                  : `${item.isFromPrice ? "From " : ""}${formatShopMoney(
                      item.priceMinor,
                      shop.currencyCode,
                    )}`}
              </span>
            </a>
          ))}
        </div>
      ) : (
        <div className="nores">
          <b>
            {catalog.q ? `No results for “${catalog.q}”` : "Nothing here yet"}
          </b>
          <p>Try another name, or ask in the shop.</p>
          {catalog.q ? (
            <Link className="btn" href={base}>
              Clear search
            </Link>
          ) : null}
        </div>
      )}
      {catalog.hasMore && shop.storefrontUrl ? (
        <a className="btn full more-link" href={shop.storefrontUrl}>
          See everything from {shop.name}
        </a>
      ) : null}
    </section>
  )
}

function NotAvailable({ shop }: { shop: ShopView }) {
  const digits = shop.phone?.replace(/[^\d+]/g, "") ?? ""
  return (
    <section className="sec na">
      <h2 className="na-h">Not open for shopping here yet</h2>
      <p>
        {shop.name} hasn’t turned on shopping with ẸwáTrade. Ask in the shop, or
        check back soon.
      </p>
      <ul className="rows">
        {shop.place ? (
          <li>
            <div className="row">
              <Icon name="pin" />
              <span className="rt">
                <b>{shop.place}</b>
              </span>
            </div>
          </li>
        ) : null}
        {shop.phone ? (
          <>
            <li>
              <a className="row" href={`tel:${digits}`}>
                <Icon name="phone" />
                <span className="rt">
                  <b>{shop.phone}</b>
                  <small>Call the shop</small>
                </span>
              </a>
            </li>
            <li>
              <a
                className="row"
                href={`https://wa.me/${digits.replace(/^\+/, "")}`}
              >
                <WhatsAppIcon />
                <span className="rt">
                  <b>WhatsApp the shop</b>
                </span>
              </a>
            </li>
          </>
        ) : null}
      </ul>
    </section>
  )
}

/** Photo, or the name's first letters when there is none or it fails. */
function ItemTile({
  name,
  photoUrl,
}: {
  name: string
  photoUrl: string | null
}) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="tile">
      {photoUrl && !failed ? (
        <img
          src={photoUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{name.slice(0, 2).toUpperCase()}</span>
      )}
    </span>
  )
}
