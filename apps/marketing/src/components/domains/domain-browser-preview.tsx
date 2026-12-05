import { DomainIcon } from "./domain-icons"
import { type BrowserPreview, storeTitle } from "./domain-search-state"

type Product = { name: string; price: string; a: string; c: string }

const foodPattern = /food|kitchen|chop|mama|eat|grill|cake|bake|rice|suya|chef/

function sampleStore(label: string | null) {
  const food = foodPattern.test(label ?? "")
  const products: Product[] = food
    ? [
        {
          a: "#d9572b",
          c: "#d9572b",
          name: "Jollof rice tray",
          price: "₦12,000",
        },
        {
          a: "#9c3d1c",
          c: "#9c3d1c",
          name: "Peppered chicken",
          price: "₦6,500",
        },
        {
          a: "#e0a33a",
          c: "#e0a33a",
          name: "Small chops box",
          price: "₦8,000",
        },
        { a: "#6e1f3c", c: "#6e1f3c", name: "Zobo, 1 litre", price: "₦2,500" },
      ]
    : [
        {
          a: "#d9573b",
          c: "#1d4e89",
          name: "Ankara print, 6 yards",
          price: "₦18,500",
        },
        { a: "#c99a2e", c: "#5b2a86", name: "Aso-oke set", price: "₦42,000" },
        { a: "#e8d9b0", c: "#a8842c", name: "Lace, gold", price: "₦35,000" },
        { a: "#24467a", c: "#9fb7d9", name: "Adire indigo", price: "₦15,000" },
      ]
  const banner = food
    ? "Hot meals, delivered across Lagos"
    : "Fresh fabrics, delivered across Lagos"
  return { banner, products }
}

function Store({ label }: { label: string | null }) {
  const { banner, products } = sampleStore(label)
  return (
    <div className="dms-store" key={label ?? "_"}>
      <div className="dms-store-head">
        <b>{storeTitle(label)}</b>
        <span>Shop</span>
        <span>About</span>
        <span className="dms-cart">
          <DomainIcon name="bag" /> 0
        </span>
      </div>
      <div className="dms-banner">
        <div>
          <small>New this week</small>
          <strong>{banner}</strong>
        </div>
        <span className="dms-banner-btn">Shop now</span>
      </div>
      <div className="dms-grid">
        {products.map((product) => (
          <div className="dms-prod" key={product.name}>
            <div
              className="dms-swatch"
              style={
                { "--a": product.a, "--c": product.c } as React.CSSProperties
              }
            />
            <span>{product.name}</span>
            <b>{product.price}</b>
          </div>
        ))}
      </div>
    </div>
  )
}

function View({ preview }: { preview: BrowserPreview }) {
  if (preview.mode === "taken") {
    return (
      <div className="dms-empty">
        <div className="dms-empty-mark">
          <DomainIcon name="x" />
        </div>
        <b>{preview.url}</b>
        <span>
          belongs to someone else. Pick the other ending or a close match.
        </span>
      </div>
    )
  }
  if (preview.mode === "premium") {
    return (
      <div className="dms-empty">
        <div className="dms-empty-mark">
          <DomainIcon name="sparkle" />
        </div>
        <b>{preview.url}</b>
        <span>
          is a premium name. We can’t sell premium names yet, so pick another
          ending or a close match.
        </span>
      </div>
    )
  }
  if (preview.mode === "offline") {
    return (
      <div className="dms-empty dms-empty--wait">
        <div className="dms-empty-mark">
          <DomainIcon name="wifiOff" />
        </div>
        <b>We can’t check {preview.url} right now</b>
        <span>
          Domain search is offline. You can still continue, and we check the
          name before you pay anything.
        </span>
      </div>
    )
  }
  return <Store label={preview.label} />
}

/** Decorative: the real state is announced by the search panel. */
export function DomainBrowserPreview({
  preview,
  tld,
}: { preview: BrowserPreview; tld: string }) {
  const ok = preview.mode === "available"
  return (
    <div className="dms-browser" data-mode={preview.mode} aria-hidden="true">
      <div className="dms-bar">
        <span className="dms-dots">
          <i />
          <i />
          <i />
        </span>
        <div
          className={`dms-url${ok ? " is-ok" : preview.mode === "taken" ? " is-taken" : ""}`}
        >
          {preview.mode === "checking" ? (
            <span className="dms-spin" />
          ) : ok ? (
            <DomainIcon name="lock" className="dms-ok" />
          ) : (
            <DomainIcon name="globe" />
          )}
          <span className="dms-url-text">
            {preview.url ? (
              <b>{preview.url}</b>
            ) : (
              <span className="dms-ph">yourbusiness.{tld}</span>
            )}
          </span>
          {preview.chip ? (
            <em className={`dms-chip dms-chip--${preview.mode}`}>
              {preview.chip}
            </em>
          ) : null}
        </div>
      </div>
      <div className="dms-view">
        <View preview={preview} />
      </div>
    </div>
  )
}
