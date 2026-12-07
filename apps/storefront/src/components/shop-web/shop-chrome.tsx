"use client"

import {
  SHOP_ENTRY_CHOICE_KEY,
  type ShopEntryChoice,
  type ShopPlatform,
  platformFromUserAgent,
  readEntryChoice,
} from "@/lib/shop-web/core"
import Link from "next/link"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { AppIcon, AppleIcon, Icon, PlayIcon } from "./icons"
import { QrCode } from "./qr-code"
import { errorText, shopCall } from "./shop-call"
import type { ShopView } from "./types"

export type ShopDevice = { platform: ShopPlatform; osVersion: string | null }

/** Platform from the browser (iPadOS Safari reports a Mac with touch). */
export function useShopDevice(): ShopDevice | null {
  const [device, setDevice] = useState<ShopDevice | null>(null)
  useEffect(() => {
    const read = platformFromUserAgent(navigator.userAgent)
    const ipad =
      read.platform === "other" &&
      /Macintosh/.test(navigator.userAgent) &&
      navigator.maxTouchPoints > 1
    setDevice(ipad ? { platform: "ios", osVersion: null } : read)
  }, [])
  return device
}

function readStored(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* Private mode: the choice just isn't remembered. */
  }
}

/** First-visit "app or web", remembered per browser. `undefined` until read. */
export function useEntryChoice() {
  const [choice, setChoice] = useState<ShopEntryChoice | null | undefined>(
    undefined,
  )
  useEffect(() => {
    setChoice(readEntryChoice(readStored(SHOP_ENTRY_CHOICE_KEY)))
  }, [])
  const remember = useCallback((next: ShopEntryChoice) => {
    writeStored(SHOP_ENTRY_CHOICE_KEY, next)
    setChoice(next)
  }, [])
  return { choice, remember }
}

export function ShopMark({ shop }: { shop: ShopView }) {
  return (
    <span className="mark">
      {shop.logoSrc ? <img src={shop.logoSrc} alt="" /> : shop.initials}
    </span>
  )
}

export function ShopTop({
  shop,
  backHref,
  title,
  sub,
  locked,
  right,
}: {
  shop: ShopView
  backHref?: string
  title?: string
  sub?: string
  locked?: boolean
  right?: ReactNode
}) {
  return (
    <header className="top">
      <div className="wrap top-in">
        {backHref ? (
          <Link className="ib back" href={backHref} aria-label="Back">
            <Icon name="chevL" />
          </Link>
        ) : (
          <ShopMark shop={shop} />
        )}
        <div className="top-t">
          <b>{title ?? shop.name}</b>
          {sub ? <small>{sub}</small> : null}
        </div>
        {locked ? (
          <span className="tag">
            <Icon name="lock" />
            Locked
          </span>
        ) : null}
        <span className="sp" />
        {right}
      </div>
    </header>
  )
}

export function ShopFooter({ shop }: { shop: ShopView }) {
  return (
    <footer className="sfoot">
      <div className="wrap">
        <span>
          <strong>{shop.name}</strong>
          {shop.place ? ` · ${shop.place}` : ""}
        </span>
        <span>Shop with ẸwáTrade</span>
      </div>
    </footer>
  )
}

export function Sheet({
  label,
  onClose,
  children,
}: {
  label: string
  onClose?: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!onClose) return
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [onClose])
  return (
    <>
      <button
        type="button"
        className="scrim"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
      />
      {/* biome-ignore lint/a11y/useSemanticElements: a CSS bottom sheet; <dialog> top-layer styles fight the flat layout */}
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label}>
        <span className="grab" />
        {children}
      </div>
    </>
  )
}

function handoffSignals(device: ShopDevice) {
  let timeZone: string | null = null
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  } catch {
    timeZone = null
  }
  return {
    platform: device.platform,
    osVersion: device.osVersion,
    language: navigator.language || null,
    timeZone,
    screen: { width: window.screen.width, height: window.screen.height },
  }
}

type Handoff = {
  clipboardCode: string
  clipboardText: string
  iosUrl: string | null
  androidUrl: string | null
}
type DownloadState =
  | { step: "closed" }
  | { step: "working" }
  | { step: "copied" | "blocked"; handoff: Handoff }
  | { step: "play"; handoff: Handoff }
  | { step: "noplay"; handoff: Handoff | null }
  | { step: "desktop" }
  | { step: "failed"; message: string }

/**
 * Download with install handoff (plan H1): the tap records a 24-hour handoff
 * for this shop. iPhone copies the shop link with the code (Paste in the app
 * finds the shop), then the App Store; Android opens Google Play with the
 * referrer, which the app reads on first launch.
 */
export function useShopDownload(
  shop: ShopView,
  device: ShopDevice | null,
  /** "Continue on the web instead": the shopper picked the web after all. */
  onWeb?: () => void,
) {
  const [state, setState] = useState<DownloadState>({ step: "closed" })

  const start = useCallback(() => {
    if (!device) return
    if (device.platform === "other") {
      setState({ step: "desktop" })
      return
    }
    setState({ step: "working" })
    const created = shopCall<Handoff>("handoff.create", {
      token: shop.token,
      signals: handoffSignals(device),
    })
    if (device.platform === "ios") {
      // Copy inside the tap: Safari keeps the gesture for a ClipboardItem
      // whose text is still on its way.
      let copy: Promise<unknown> = Promise.reject(new Error("no clipboard"))
      try {
        if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write)
          copy = navigator.clipboard.write([
            new ClipboardItem({
              "text/plain": created.then(
                (handoff) =>
                  new Blob([handoff.clipboardText], { type: "text/plain" }),
              ),
            }),
          ])
        else
          copy = created.then((handoff) =>
            navigator.clipboard.writeText(handoff.clipboardText),
          )
      } catch (error) {
        copy = Promise.reject(error)
      }
      created
        .then(async (handoff) => {
          const copied = await copy.then(
            () => true,
            () => false,
          )
          setState({ step: copied ? "copied" : "blocked", handoff })
        })
        .catch((error) =>
          setState({ step: "failed", message: errorText(error) }),
        )
      return
    }
    created
      .then((handoff) => {
        if (!handoff.androidUrl) {
          setState({ step: "noplay", handoff })
          return
        }
        setState({ step: "play", handoff })
        window.location.href = handoff.androidUrl
      })
      .catch((error) => setState({ step: "failed", message: errorText(error) }))
  }, [device, shop.token])

  const close = useCallback(() => setState({ step: "closed" }), [])
  const continueOnWeb = useCallback(() => {
    onWeb?.()
    setState({ step: "closed" })
  }, [onWeb])

  const copyAgain = useCallback(async (handoff: Handoff) => {
    try {
      await navigator.clipboard.writeText(handoff.clipboardText)
      setState({ step: "copied", handoff })
    } catch {
      setState({ step: "blocked", handoff })
    }
  }, [])

  const sheet =
    state.step === "closed" ? null : (
      <Sheet label="Get the ẸwáTrade app" onClose={close}>
        <div className="handoff">
          <DownloadBody
            shop={shop}
            state={state}
            onCopy={copyAgain}
            onClose={continueOnWeb}
          />
        </div>
      </Sheet>
    )
  return { start, sheet, open: state.step !== "closed" }
}

function DownloadBody({
  shop,
  state,
  onCopy,
  onClose,
}: {
  shop: ShopView
  state: Exclude<DownloadState, { step: "closed" }>
  onCopy: (handoff: Handoff) => void
  onClose: () => void
}) {
  const back = (
    <button type="button" className="btn ghost full" onClick={onClose}>
      Continue on the web instead
    </button>
  )
  if (state.step === "working")
    return (
      <>
        <span className="spin" />
        <h2>Getting the app ready…</h2>
      </>
    )
  if (state.step === "failed")
    return (
      <>
        <span className="okmark warn">
          <Icon name="alert" />
        </span>
        <h2>That didn’t work</h2>
        <p>{state.message}</p>
        {back}
      </>
    )
  if (state.step === "desktop")
    return (
      <>
        <h2>Shop {shop.name} on your phone</h2>
        <p>Scan with your phone’s camera. Scanning items works in the shop.</p>
        <div className="qrbox">
          <QrCode
            value={`${window.location.origin}/s/${shop.token}`}
            label={`Link to ${shop.name}`}
          />
        </div>
        <p className="fine">App Store · Google Play</p>
        <button type="button" className="btn ghost full" onClick={onClose}>
          Continue here
        </button>
      </>
    )
  if (state.step === "copied" || state.step === "blocked") {
    const copied = state.step === "copied"
    return (
      <>
        <span className={copied ? "okmark" : "okmark warn"}>
          <Icon name={copied ? "check" : "clip"} />
        </span>
        <h2>{copied ? "Code copied" : "Copy this code"}</h2>
        <p>
          {copied ? (
            <>
              Install ẸwáTrade, open it and tap <b>Paste</b>. It takes you
              straight to {shop.name}.
            </>
          ) : (
            "We couldn’t copy it for you. Copy it now, then paste it in the app."
          )}
        </p>
        <div className="code">
          <span>{state.handoff.clipboardCode}</span>
          {copied ? null : (
            <button
              type="button"
              className="btn sm"
              onClick={() => onCopy(state.handoff)}
            >
              Copy
            </button>
          )}
        </div>
        <ol className="steps">
          <li>
            <b>1</b>
            <span>Get ẸwáTrade on the App Store</span>
          </li>
          <li>
            <b>2</b>
            <span>
              Open it and tap{" "}
              <span className="paste">
                <Icon name="clip" />
                Paste
              </span>
            </span>
          </li>
        </ol>
        {state.handoff.iosUrl ? (
          <a className="btn pri full store" href={state.handoff.iosUrl}>
            <AppleIcon />
            Get it on the App Store
          </a>
        ) : (
          <p className="fine">The app isn’t on the App Store yet.</p>
        )}
        {back}
      </>
    )
  }
  if (state.step === "play")
    return (
      <>
        <span className="spin" />
        <h2>Opening Google Play…</h2>
        <p>
          Install ẸwáTrade and open it. It takes you straight to {shop.name}.
        </p>
        <a className="txtlink" href={state.handoff.androidUrl ?? "#"}>
          Not opening? Get it on Google Play
        </a>
        {back}
      </>
    )
  return (
    <>
      <span className="okmark warn">
        <Icon name="alert" />
      </span>
      <h2>Google Play didn’t open</h2>
      <p>
        {state.handoff?.androidUrl
          ? `Get ẸwáTrade, then open it. It takes you straight to ${shop.name}.`
          : "The app isn’t on Google Play yet. Keep shopping here on the web."}
      </p>
      {state.handoff?.androidUrl ? (
        <a className="btn pri full store" href={state.handoff.androidUrl}>
          <PlayIcon />
          Get it on Google Play
        </a>
      ) : null}
      {back}
    </>
  )
}

/** Header link once the shopper chose the web: opens the Download handoff. */
export function OpenAppLink({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="txtbtn" onClick={onOpen}>
      <AppIcon className="xs" />
      Open app
    </button>
  )
}

const AGES = [
  ["AGE_13_TO_15", "13–15"],
  ["AGE_16_TO_17", "16–17"],
  ["ADULT", "18 or older"],
] as const

const legalOrigin = (
  process.env.NEXT_PUBLIC_MARKETING_URL ?? "https://www.ewatrade.com"
).replace(/\/$/, "")

/**
 * A guest shopper for this browser (plan H2) before the first order: an age
 * range and the Terms, nothing else. Securing it later keeps the orders.
 */
export function GuestStartSheet({
  shop,
  onStarted,
  onClose,
}: {
  shop: ShopView
  onStarted: () => void
  onClose: () => void
}) {
  const [ageBand, setAgeBand] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = async () => {
    if (!ageBand) return
    setBusy(true)
    setError(null)
    try {
      await shopCall("guest.start", {
        token: shop.token,
        ageBand,
        accepted: true,
      })
      onStarted()
    } catch (failure) {
      setError(errorText(failure))
      setBusy(false)
    }
  }
  return (
    <Sheet label="Before you start" onClose={onClose}>
      <h3>Before you start</h3>
      <p className="fine">How old are you?</p>
      <div className="seg">
        {AGES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={ageBand === value}
            onClick={() => setAgeBand(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="fine">
        By continuing you agree to the{" "}
        <a href={`${legalOrigin}/terms`} target="_blank" rel="noreferrer">
          Terms
        </a>{" "}
        and the{" "}
        <a href={`${legalOrigin}/privacy`} target="_blank" rel="noreferrer">
          Privacy Notice
        </a>
        .
      </p>
      {error ? <p className="err">{error}</p> : null}
      <div className="stack">
        <button
          type="button"
          className="btn pri full"
          disabled={!ageBand || busy}
          onClick={start}
        >
          <Icon name="scan" />
          {busy ? "Starting…" : "Create order"}
        </button>
      </div>
    </Sheet>
  )
}
