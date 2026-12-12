import { Icon } from "@/components/marketing/icon"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { type CSSProperties, useId, useRef, useState } from "react"

const products = [
  {
    id: 0,
    label: "Shop body oil",
    title: "Baobab body oil",
    size: "100 ml",
    price: 18500,
    stock: 12,
    tint: "#c76416",
    wash: "#f9e4c9",
    type: "pump",
  },
  {
    id: 1,
    label: "Shop shea butter",
    title: "Shea body butter",
    size: "200 g",
    price: 12000,
    stock: 3,
    tint: "#765335",
    wash: "#f2e3d8",
    type: "jar",
  },
  {
    id: 4,
    label: "Request a fragrance",
    title: "Fragrance blending",
    size: "50 ml",
    price: 32000,
    stock: 1,
    tint: "#d09124",
    wash: "#f7eccc",
    type: "mist",
  },
] as const
type Product = (typeof products)[number]

function Bottle({ product }: { product: Product }) {
  const gradient = useId()
  const jar = product.type === "jar"
  const pump = product.type === "pump"
  const width = jar ? 62 : pump ? 36 : 42
  const x = 50 - width / 2
  const y = jar ? 48 : 29
  const cap = jar ? 64 : pump ? 19 : 22
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" className="photo">
      <defs>
        <linearGradient id={gradient}>
          {[
            "#170e08aa",
            "#ffffff22",
            "#ffffff70",
            "#ffffff10",
            "#10060011",
            "#1e0b0088",
            "#ffffff55",
            "#13050099",
          ].map((color, i) => (
            <stop key={color} offset={i / 7} stopColor={color} />
          ))}
        </linearGradient>
      </defs>
      <ellipse cx="53" cy="87" rx={width * 0.7} ry="4" fill="#452f1824" />
      {pump && <path d="M48 22V13H39V9H65L70 13H53V22Z" fill="#1e1816" />}
      {[product.tint, `url(#${gradient})`].map((fill) => (
        <rect
          key={fill}
          x={x}
          y={y}
          width={width}
          height={86 - y}
          rx={jar ? 6 : 9}
          fill={fill}
        />
      ))}
      {["#241e19", `url(#${gradient})`].map((fill) => (
        <rect
          key={fill}
          x={50 - cap / 2}
          y={y - 11}
          width={cap}
          height="13"
          rx="2"
          fill={fill}
        />
      ))}
      <rect
        x={x + 2}
        y={jar ? 55 : 45}
        width={width - 4}
        height={jar ? 24 : 30}
        fill="#fff8e8"
      />
      <g textAnchor="middle" fill="#231e1a">
        <text x="50" y={jar ? 67 : 59} fontFamily="Georgia,serif" fontSize="11">
          Orí
        </text>
        <text x="50" y={jar ? 73 : 66} fontSize="3" letterSpacing=".4">
          {jar ? "SHEA" : pump ? "BAOBAB" : "NEROLI"}
        </text>
      </g>
    </svg>
  )
}

function Seal() {
  return (
    <svg
      aria-hidden="true"
      width="48"
      height="48"
      viewBox="0 0 40 40"
      fill="currentColor"
    >
      {Array.from({ length: 12 }, (_, i) => i * 30).map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 20 20)`}
          d="M18 16L15 2Q18 1 21 1L21 15Z"
        />
      ))}
    </svg>
  )
}

export type StoreBrand = { url: string; name: string } | null

function Branding({ brand }: { brand: StoreBrand }) {
  return (
    <>
      <div className="address">
        <i />
        <span>{brand?.url ?? "oribotanics.com.ng"}</span>
      </div>
      <div className="brandShop">
        <Seal />
        <span>{brand?.name ?? "Orí Botanics"}</span>
      </div>
    </>
  )
}

export function HeroPreview({
  brand,
  onClear,
  busy,
}: { brand: StoreBrand; onClear: () => void; busy: boolean }) {
  if (brand)
    return (
      <div className="liveStore">
        <div className="mini">
          <Branding brand={brand} />
          <div className="still">
            <Bottle product={products[1]} />
            <Bottle product={products[0]} />
          </div>
          <p>Your store preview</p>
          <a href="#store">
            Explore the store <Icon name="arrow-right" size={16} />
          </a>
        </div>
        <button type="button" disabled={busy} id="restore" onClick={onClear}>
          Clear search &amp; show receipt
        </button>
      </div>
    )
  return (
    <div className="slip">
      <section className="receipt" aria-label="Sample sale">
        <div id="seal">
          <Seal />
        </div>
        <h2>Orí Botanics</h2>
        <div className="muted">Lekki, Lagos</div>
        <div className="rule">
          <span>Sale #1088</span>
          <span>9:38 am</span>
        </div>
        <div className="line">
          <span>2 × Baobab body oil</span>
          <b>₦37,000</b>
        </div>
        <div className="line">
          <span>1 × Shea body butter</span>
          <b>₦12,000</b>
        </div>
        <div className="rule sum">
          <span>Total</span>
          <b>₦49,000</b>
        </div>
        <div className="line">
          <span>Transfer</span>
          <b id="paid">₦49,000</b>
        </div>
        <div className="line">
          <span>Balance due</span>
          <b id="due">₦0</b>
        </div>
        <div className="end">
          <span className="muted">Sample sale</span>
          <div className="stamp" id="stamp">
            PAID
          </div>
        </div>
      </section>
    </div>
  )
}

type Step = "display" | "review" | "finish"

export function StorePreview({
  brand,
  enabled,
}: { brand: StoreBrand; enabled: boolean }) {
  const [product, setProduct] = useState<Product>(products[0])
  const [qty, setQty] = useState(1)
  const [step, setStep] = useState<Step>("display")
  const shop = useRef<HTMLDivElement>(null)
  const service = product.type === "mist"
  const summary = (
    <div className="line">
      <b>{product.title}</b>
      <b aria-live="polite">₦{(qty * product.price).toLocaleString("en-NG")}</b>
    </div>
  )
  function action(next: Step, label: string) {
    return (
      <button
        type="button"
        className="shopAction"
        data-bag={next === "display" ? "edit" : next}
        onClick={() => {
          setStep(next)
          requestAnimationFrame(() =>
            shop.current
              ?.querySelector<HTMLButtonElement>(".shopAction")
              ?.focus({ preventScroll: true }),
          )
        }}
      >
        {label} <Icon name="arrow-right" size={18} />
      </button>
    )
  }
  return (
    <section id="store" className="wrap split">
      <div>
        <h2>
          Your storefront.
          <br />
          <em>Open all day.</em>
        </h2>
        <p>
          Share one link for products and services. Customers can choose a
          quantity, order for pickup or request a custom fragrance.
        </p>
        <fieldset id="browse" aria-label="Store preview">
          {products.map((item) => (
            <button
              key={item.id}
              data-product={item.id}
              type="button"
              aria-pressed={item === product}
              onClick={() => {
                setProduct(item)
                setStep("display")
                setQty(1)
                if (window.matchMedia("(max-width:730px)").matches)
                  shop.current?.scrollIntoView({ block: "nearest" })
              }}
            >
              {item.label}
              <Icon name="arrow-right" size={21} />
            </button>
          ))}
        </fieldset>
        {enabled && (
          <a className="returnSearch" href="#domains">
            {brand
              ? "Back to your domain search"
              : "Find a domain for your store"}{" "}
            <Icon name="arrow-up" size={21} />
          </a>
        )}
      </div>
      <div id="shopFrame">
        <div id="shop" ref={shop}>
          <Branding brand={brand} />
          <div className="shopBody">
            {step === "display" ? (
              <>
                <div
                  className="still"
                  style={{ "--wash": product.wash } as CSSProperties}
                >
                  <Bottle product={product} />
                </div>
                {summary}
                <div className="line">
                  <span>
                    {product.size}
                    {service && " · Blended to order"}
                  </span>
                  {!service && (
                    <div className="counter">
                      <button
                        type="button"
                        data-bag="less"
                        {...marketingAttrs(
                          "quantity_decrease",
                          "features",
                          "storefront",
                        )}
                        aria-label="Remove one"
                        disabled={qty <= 1}
                        onClick={() => setQty(qty - 1)}
                      >
                        <Icon name="minus" size={16} />
                      </button>
                      <b>{qty}</b>
                      <button
                        type="button"
                        data-bag="more"
                        {...marketingAttrs(
                          "quantity_increase",
                          "features",
                          "storefront",
                        )}
                        aria-label="Add one"
                        disabled={qty >= product.stock}
                        onClick={() => setQty(qty + 1)}
                      >
                        <Icon name="plus" size={16} />
                      </button>
                    </div>
                  )}
                </div>
                {action(
                  "review",
                  service ? "Request this service" : "Add to bag",
                )}
              </>
            ) : step === "review" ? (
              <div className="review">
                <h3>{service ? "Service request" : "Your bag"}</h3>
                {summary}
                <p>
                  {qty} × {product.size} ·{" "}
                  {service ? "Request a pickup time" : "Pickup in Lekki"}
                </p>
                {action(
                  "finish",
                  service ? "Preview request" : "Preview order",
                )}
                <button
                  type="button"
                  data-bag="edit"
                  onClick={() => setStep("display")}
                >
                  Go back
                </button>
              </div>
            ) : (
              <div className="review">
                <Icon name="check-circle" size={40} />
                <h3>{service ? "Request" : "Order"} preview</h3>
                {summary}
                <p>
                  A customer would enter their contact details and confirm
                  pickup here. Nothing was sent.
                </p>
                {action("display", "Back to shop")}
              </div>
            )}
          </div>
        </div>
        <small>
          {brand
            ? "Sample products from Orí Botanics"
            : "Sample storefront · Orí Botanics"}
        </small>
      </div>
    </section>
  )
}
