"use client"

import { preorderPlacesLow } from "@ewatrade/storefront-contracts/preorders"
import { formatDate } from "@ewatrade/utils/dayjs"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useState } from "react"
import {
  type PreorderForm,
  nairaToKobo,
  previewSchedule,
} from "./preorder-form"

type Quota = {
  placedUnits: number
  confirmedUnits: number
  minUnits: number | null
  maxUnits: number | null
  placesLeft: number | null
}

const STATE_LABEL = {
  GATHERING: "Gathering",
  CONFIRMED: "Confirmed",
  FULLY_BOOKED: "Fully booked",
  OPEN: "Open",
} as const

const naira = (minor: number | string) =>
  formatFinanceMoney(String(minor), "NGN").replace(/\.00$/, "")

const day = (date: string) => formatDate(`${date}T12:00:00Z`)

/** What a buyer sees on the product page, updating as the merchant types. */
export function PreorderPreview({
  form,
  today,
  itemName,
  storeName,
  shippingMinor,
  shippingMode,
  quota,
  expectedAt,
}: {
  form: PreorderForm
  today: string
  itemName: string
  storeName: string
  shippingMinor: string | null
  shippingMode: "FIXED" | "LATER"
  quota: Quota | null
  expectedAt: Date | string | null
}) {
  const [quantity, setQuantity] = useState(1)
  const min = Number(form.minUnits) || null
  const max = Number(form.maxUnits) || null
  const confirmed = quota?.confirmedUnits ?? 0
  const placed = quota?.placedUnits ?? 0
  const placesLeft = max === null ? null : Math.max(0, max - placed)
  const state =
    max !== null && placesLeft === 0
      ? "FULLY_BOOKED"
      : min !== null
        ? confirmed >= min
          ? "CONFIRMED"
          : "GATHERING"
        : "OPEN"
  const low = preorderPlacesLow({
    maxUnits: max,
    placesLeft,
    lowPlacesThreshold: null,
  })
  const price = Number(nairaToKobo(form.unitPrice) ?? "0")
  const shipping = shippingMinor === null ? null : Number(shippingMinor)
  const schedule = previewSchedule(form, today, quantity, shippingMinor)
  const payToBook = form.paymentMode === "PAY_TO_BOOK"
  const firstMinor = (schedule ?? [])
    .filter((line) => line.atBooking)
    .reduce((sum, line) => sum + line.amountMinor, 0)
  const progressOf = min ?? max
  const headline =
    state === "GATHERING"
      ? `${confirmed} of ${min} booked to start`
      : state === "CONFIRMED"
        ? "Going ahead"
        : state === "FULLY_BOOKED"
          ? "No places left"
          : placed
            ? `${placed} booked`
            : "Open for booking"
  const lineLabel = (kind: string, atBooking: boolean, date: string | null) => {
    if (kind === "SHIPPING")
      return atBooking ? "Shipping, with first payment" : "Shipping"
    if (atBooking) return payToBook ? "Pay now" : "After approval"
    if (kind === "BALANCE") return `Balance by ${date ? day(date) : "—"}`
    return `By ${date ? day(date) : "—"}`
  }

  return (
    <div className="w-full max-w-[340px] overflow-hidden rounded-[26px] border-8 border-neutral-900 bg-[#f6f3ee] text-[#1d1b18] dark:bg-[#191816] dark:text-[#f2efe9]">
      <div className="flex flex-col gap-3 pb-4 text-[13px]">
        <div className="flex justify-between px-4 pt-3 text-xs font-bold">
          <span className="truncate">{storeName}</span>
          <span>Cart</span>
        </div>
        <div className="relative mx-4 h-32 rounded-2xl bg-gradient-to-br from-[#d9d2c5] to-[#efe9de] dark:from-[#3a3631] dark:to-[#2a2724]">
          <span className="absolute top-2.5 left-2.5 rounded-full bg-[#1d1b18] px-2.5 py-0.5 text-[11px] font-bold text-[#f6f3ee] dark:bg-[#f2efe9] dark:text-[#191816]">
            Preorder
          </span>
        </div>
        <div className="mx-4">
          <p className="text-[17px] font-bold">{itemName}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <b className="text-xl tabular-nums">
              {naira(price + (shipping ?? 0))}
            </b>
            <span className="text-xs text-[#77716a]">
              {shipping === null
                ? shippingMode === "LATER"
                  ? "+ shipping once set"
                  : "+ shipping"
                : `incl. ${naira(shipping)} shipping`}
            </span>
          </p>
        </div>
        <div className="mx-4 flex flex-col gap-2 rounded-xl bg-white p-3 dark:bg-[#23211e]">
          <div className="flex items-center justify-between font-bold">
            <span>{headline}</span>
            <span
              className={
                state === "FULLY_BOOKED"
                  ? "rounded-full bg-[#f3e1dc] px-2 py-0.5 text-[11px] text-[#9b3a24]"
                  : "rounded-full bg-[#e7efe9] px-2 py-0.5 text-[11px] text-[#1f5c46] dark:bg-[#233229] dark:text-[#7cc4a5]"
              }
            >
              {STATE_LABEL[state]}
            </span>
          </div>
          {progressOf ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-[#e7efe9] dark:bg-[#233229]">
              <div
                className="h-full rounded-full bg-[#1f5c46] dark:bg-[#7cc4a5]"
                style={{
                  width: `${Math.min(100, ((min ? confirmed : placed) / progressOf) * 100)}%`,
                }}
              />
            </div>
          ) : null}
          <div className="flex justify-between gap-2 text-xs text-[#77716a]">
            <span>
              Book by {form.deadlineDate ? day(form.deadlineDate) : "—"}
            </span>
            {low ? (
              <span className="font-bold text-[#b4501f]">
                {placesLeft} {placesLeft === 1 ? "place" : "places"} left
              </span>
            ) : expectedAt ? (
              <span>Arrives ~{formatDate(expectedAt)} (estimate)</span>
            ) : null}
          </div>
        </div>
        <div className="mx-4 flex flex-col gap-2 rounded-xl bg-white p-3 dark:bg-[#23211e]">
          <div className="flex items-center justify-between">
            <b>Quantity</b>
            <div className="flex items-center rounded-full border border-black/15 dark:border-white/15">
              <button
                type="button"
                aria-label="Fewer units"
                className="h-7 w-8"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                −
              </button>
              <b className="min-w-5 text-center tabular-nums">{quantity}</b>
              <button
                type="button"
                aria-label="More units"
                className="h-7 w-8"
                onClick={() =>
                  setQuantity((q) => Math.min(placesLeft || 99, q + 1))
                }
              >
                +
              </button>
            </div>
          </div>
          <dl className="flex flex-col gap-1">
            <div className="flex justify-between">
              <dt className="text-[#77716a]">Item × {quantity}</dt>
              <dd className="tabular-nums">{naira(price * quantity)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[#77716a]">
                Shipping{shipping === null ? "" : ` × ${quantity}`}
              </dt>
              <dd className="tabular-nums">
                {shipping !== null
                  ? naira(shipping * quantity)
                  : shippingMode === "LATER"
                    ? "To be set"
                    : "—"}
              </dd>
            </div>
            <div className="flex justify-between border-t border-dashed border-black/20 pt-1.5 font-bold dark:border-white/20">
              <dt>Total{shipping === null ? " before shipping" : ""}</dt>
              <dd className="tabular-nums">
                {naira((price + (shipping ?? 0)) * quantity)}
              </dd>
            </div>
          </dl>
          {shipping === null && shippingMode === "LATER" ? (
            <p className="text-xs text-[#77716a]">
              Shipping to be set — you’ll pay it once set.
            </p>
          ) : null}
        </div>
        <div className="mx-4 flex flex-col gap-2 rounded-xl bg-white p-3 dark:bg-[#23211e]">
          <b>Payment plan</b>
          {schedule ? (
            <dl className="flex flex-col gap-1">
              {schedule.map((line, index) => (
                <div key={line.key} className="flex justify-between">
                  <dt className="text-[#77716a]">
                    {line.kind === "FULL"
                      ? payToBook
                        ? "Pay now"
                        : "Pay after approval"
                      : lineLabel(line.kind, line.atBooking, line.dueDate)}
                  </dt>
                  <dd
                    className={
                      index === 0
                        ? "font-bold text-[#1f5c46] tabular-nums dark:text-[#7cc4a5]"
                        : "font-bold tabular-nums"
                    }
                  >
                    {naira(line.amountMinor)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-xs text-[#77716a]">
              Finish the plan to preview it.
            </p>
          )}
          <p className="text-xs text-[#77716a]">
            {payToBook
              ? `We hold your place for ${Number(form.holdHours) || 24} hours while the shop checks your transfer.`
              : "The shop approves your booking, then you pay."}
          </p>
        </div>
        <button
          type="button"
          tabIndex={-1}
          disabled={state === "FULLY_BOOKED"}
          className="mx-4 h-11 rounded-full bg-[#1f5c46] text-sm font-bold text-white disabled:bg-black/25 dark:bg-[#7cc4a5] dark:text-[#10241b]"
        >
          {state === "FULLY_BOOKED"
            ? "Fully booked"
            : payToBook
              ? `Book · pay ${naira(firstMinor)} now`
              : "Request to book"}
        </button>
      </div>
    </div>
  )
}
