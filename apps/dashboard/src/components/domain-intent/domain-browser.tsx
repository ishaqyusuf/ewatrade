import { CONNECTION_STEPS } from "./model"

const PATHS = {
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  globe:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-9 9h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  wifiOff:
    "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.7M19 13a10 10 0 0 0-2.4-1.7M2 9.3a15 15 0 0 1 4.5-2.8M22 9.3A15 15 0 0 0 11 5.1M12 20h.01",
  bag: "M6 7h12l1 14H5zM9 7a3 3 0 0 1 6 0",
} as const

export function DxIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

export type BrowserMode =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "available" }
  | { kind: "taken" }
  | { kind: "offline" }
  | { kind: "waiting" }
  | { kind: "connecting"; stage: number }
  | { kind: "live" }

const CHIP: Record<
  BrowserMode["kind"],
  { label: string; tone: "ok" | "wait" | "info" | "" } | null
> = {
  idle: null,
  loading: { label: "Checking", tone: "" },
  available: { label: "Available", tone: "ok" },
  taken: { label: "Taken", tone: "" },
  offline: { label: "Can’t check now", tone: "wait" },
  waiting: { label: "Waiting for payment", tone: "wait" },
  connecting: { label: "Connecting", tone: "info" },
  live: { label: "Live", tone: "ok" },
}

function title(name: string) {
  return (name || "Your business")
    .replace(/-+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

const naira = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    currency: "NGN",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(amount)

/**
 * The store at its new address. `storeName` is the real business name when
 * known; the items are samples, as in the signup preview.
 */
export function DomainBrowser({
  domain,
  storeName,
  mode,
}: {
  domain: string
  storeName?: string | null
  mode: BrowserMode
}) {
  const name = storeName?.trim() || domain.split(".")[0] || ""
  const chip = CHIP[mode.kind]
  const ok =
    mode.kind === "available" ||
    mode.kind === "live" ||
    (mode.kind === "connecting" && mode.stage >= 3)
  return (
    <div className="dx-browser" data-mode={mode.kind}>
      <div className="dx-bar">
        <span className="dx-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <div
          className={`dx-url${ok ? " is-ok" : mode.kind === "taken" ? " is-taken" : ""}`}
        >
          {mode.kind === "loading" ||
          (mode.kind === "connecting" && mode.stage < 3) ? (
            <span className="dx-spin" aria-hidden="true" />
          ) : (
            <DxIcon
              name={
                ok ? (mode.kind === "available" ? "check" : "lock") : "globe"
              }
            />
          )}
          <span className="dx-url-text">
            {domain ? <b>{domain}</b> : "yourbusiness.com.ng"}
          </span>
          {chip ? (
            <em
              className={`dx-chip${chip.tone ? ` dx-chip--${chip.tone}` : ""}`}
            >
              {chip.label}
            </em>
          ) : null}
        </div>
      </div>
      <div className="dx-view">
        <BrowserView domain={domain} name={name} mode={mode} />
      </div>
    </div>
  )
}

function BrowserView({
  domain,
  name,
  mode,
}: {
  domain: string
  name: string
  mode: BrowserMode
}) {
  if (mode.kind === "taken")
    return (
      <div className="dx-empty">
        <div className="dx-empty-mark">
          <DxIcon name="x" />
        </div>
        <b>{domain}</b>
        <span>belongs to someone else. Pick a close match.</span>
      </div>
    )
  if (mode.kind === "offline")
    return (
      <div className="dx-empty dx-empty--wait">
        <div className="dx-empty-mark">
          <DxIcon name="wifiOff" />
        </div>
        <b>We can’t check {domain} right now</b>
        <span>Your store stays open on its free address meanwhile.</span>
      </div>
    )
  if (mode.kind === "connecting")
    return <ConnectionSteps domain={domain} stage={mode.stage} />
  return <StorePreview name={name} live={mode.kind === "live"} />
}

export function ConnectionSteps({
  domain,
  stage,
}: {
  domain: string
  stage: number
}) {
  return (
    <ol className="dx-connect" aria-label="Connection steps">
      {CONNECTION_STEPS.map((label, index) => {
        const state =
          index < stage ? "is-done" : index === stage ? "is-now" : ""
        return (
          <li
            className={`dx-cstep ${state}`}
            key={label}
            aria-current={index === stage ? "step" : undefined}
          >
            <span>{index < stage ? <DxIcon name="check" /> : null}</span>
            {index === 1 ? `Registering ${domain}` : label}
          </li>
        )
      })}
    </ol>
  )
}

function StorePreview({ name, live }: { name: string; live: boolean }) {
  const food = /food|kitchen|chop|mama|eat|grill|cake|bake|rice|suya/i.test(
    name,
  )
  const products: [string, number, string, string][] = food
    ? [
        ["Jollof rice tray", 12000, "#d9572b", "#d9572b"],
        ["Peppered chicken", 6500, "#9c3d1c", "#9c3d1c"],
        ["Small chops box", 8000, "#e0a33a", "#e0a33a"],
        ["Zobo, 1 litre", 2500, "#6e1f3c", "#6e1f3c"],
      ]
    : [
        ["Ankara print, 6 yards", 18500, "#d9573b", "#1d4e89"],
        ["Aso-oke set", 42000, "#c99a2e", "#5b2a86"],
        ["Lace, gold", 35000, "#e8d9b0", "#a8842c"],
        ["Adire indigo", 15000, "#24467a", "#9fb7d9"],
      ]
  return (
    <div className="dx-store" aria-label="Store preview">
      <div className="dx-store-head">
        <b>{title(name)}</b>
        <span>Shop</span>
        <span>About</span>
        <span>
          <DxIcon name="bag" /> 0
        </span>
      </div>
      <div className="dx-banner">
        <div>
          <small>Sample items</small>
          <strong>
            {food
              ? "Hot meals, delivered near you"
              : "New arrivals, delivered near you"}
          </strong>
        </div>
        <span>Shop now</span>
      </div>
      <div className="dx-grid">
        {products.map(([label, price, a, c]) => (
          <div className="dx-prod" key={label}>
            <div
              className="dx-swatch"
              style={{ "--a": a, "--c": c } as React.CSSProperties}
            />
            <span>{label}</span>
            <b>{naira(price)}</b>
          </div>
        ))}
      </div>
      {live ? (
        <div className="dx-live-toast">
          <DxIcon name="lock" /> Your store is live on your own domain
        </div>
      ) : null}
    </div>
  )
}
