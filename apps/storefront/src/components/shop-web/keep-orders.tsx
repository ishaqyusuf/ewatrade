"use client"

import { useState } from "react"
import { Icon, WhatsAppIcon } from "./icons"
import { errorText, shopCall } from "./shop-call"
import { Sheet } from "./shop-chrome"
import type { ShopView } from "./types"

type Step =
  | { kind: "choose" }
  | { kind: "address"; channel: "phone" | "email" }
  | { kind: "code"; channel: "phone" | "email"; address: string }
  | { kind: "done"; address: string }

/** Nigerian numbers typed locally (0803…, 803…) → +234…; others as typed. */
export function phoneAddress(value: string) {
  const digits = value.replace(/[^\d+]/g, "")
  if (digits.startsWith("+")) return digits
  if (digits.startsWith("234")) return `+${digits}`
  return `+234${digits.replace(/^0/, "")}`
}

/**
 * "Keep your orders": secure this browser's guest in place with a phone
 * (WhatsApp code) or an email (plan H2 `shopping.secure.*`). Signing in with
 * the same number or email in the app then shows this shop and its orders.
 */
export function KeepOrdersSheet({
  shop,
  title = "Keep your orders",
  onClose,
  onSaved,
}: {
  shop: ShopView
  title?: string
  onClose: () => void
  onSaved: () => void
}) {
  const [step, setStep] = useState<Step>({ kind: "choose" })
  const [value, setValue] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (channel: "phone" | "email") => {
    const address = channel === "phone" ? phoneAddress(value) : value.trim()
    setBusy(true)
    setError(null)
    try {
      await shopCall("secure.start", { channel, address })
      setCode("")
      setStep({ kind: "code", channel, address })
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  const confirm = async (channel: "phone" | "email", address: string) => {
    setBusy(true)
    setError(null)
    try {
      await shopCall("secure.complete", { channel, address, code })
      setStep({ kind: "done", address })
      onSaved()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet label={title} onClose={onClose}>
      {step.kind === "choose" ? (
        <>
          <h2>{title}</h2>
          <p>
            Save them to an account so your orders and {shop.name} follow you to
            the ẸwáTrade app.
          </p>
          <div className="opts">
            <button
              type="button"
              className="btn full opt"
              onClick={() => {
                setValue("")
                setStep({ kind: "address", channel: "phone" })
              }}
            >
              <WhatsAppIcon />
              Continue with phone or WhatsApp
            </button>
            <button
              type="button"
              className="btn full opt"
              onClick={() => {
                setValue("")
                setStep({ kind: "address", channel: "email" })
              }}
            >
              <Icon name="mail" />
              Continue with email
            </button>
          </div>
          <div className="stack">
            <button type="button" className="btn ghost full" onClick={onClose}>
              Not now
            </button>
          </div>
        </>
      ) : step.kind === "address" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void send(step.channel)
          }}
        >
          <h2>
            {step.channel === "phone" ? "Your phone number" : "Your email"}
          </h2>
          <p className="fine">
            {step.channel === "phone"
              ? "We’ll send a 6-digit code on WhatsApp."
              : "We’ll send a 6-digit code."}
          </p>
          <label className="f">
            <span>{step.channel === "phone" ? "Phone number" : "Email"}</span>
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              inputMode={step.channel === "phone" ? "tel" : "email"}
              autoComplete={step.channel === "phone" ? "tel" : "email"}
              placeholder={
                step.channel === "phone" ? "0803 412 7790" : "you@example.com"
              }
              // biome-ignore lint/a11y/noAutofocus: the sheet opened for this field
              autoFocus
            />
          </label>
          {error ? <p className="err">{error}</p> : null}
          <div className="stack">
            <button
              type="submit"
              className="btn pri full"
              disabled={busy || value.trim().length < 3}
            >
              {busy ? "Sending…" : "Send code"}
            </button>
            <button
              type="button"
              className="btn ghost full"
              onClick={() => setStep({ kind: "choose" })}
            >
              Back
            </button>
          </div>
        </form>
      ) : step.kind === "code" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void confirm(step.channel, step.address)
          }}
        >
          <h2>Enter the code</h2>
          <p className="fine">
            Sent to {step.address}
            {step.channel === "phone" ? " on WhatsApp" : ""}.
          </p>
          <label className="f">
            <span>6-digit code</span>
            <input
              className="otp"
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              inputMode="numeric"
              autoComplete="one-time-code"
              // biome-ignore lint/a11y/noAutofocus: the code was just sent
              autoFocus
            />
          </label>
          {error ? <p className="err">{error}</p> : null}
          <div className="stack">
            <button
              type="submit"
              className="btn pri full"
              disabled={busy || code.length !== 6}
            >
              {busy ? "Checking…" : "Confirm"}
            </button>
            <button
              type="button"
              className="btn ghost full"
              disabled={busy}
              onClick={() => void send(step.channel)}
            >
              Send a new code
            </button>
          </div>
        </form>
      ) : (
        <div className="handoff">
          <span className="okmark">
            <Icon name="check" />
          </span>
          <h2>Orders saved</h2>
          <p>
            Signed in as {step.address}. Sign in with it in the ẸwáTrade app to
            see {shop.name} and your orders.
          </p>
          <div className="stack">
            <button type="button" className="btn pri full" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}

export function KeepOrdersPromptRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" className="row save" onClick={onOpen}>
      <Icon name="shield" />
      <span className="rt">
        <b>Keep this order</b>
        <small>Save it so it follows you to the app</small>
      </span>
      <Icon name="chevR" className="chev" />
    </button>
  )
}
