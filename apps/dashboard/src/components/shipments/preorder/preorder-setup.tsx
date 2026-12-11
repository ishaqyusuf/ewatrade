"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import { Button, ControlField, Input, Select, Textarea, cn } from "@ewatrade/ui"
import { formatDate } from "@ewatrade/utils/dayjs"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useDeferredValue, useMemo, useState } from "react"
import {
  type ShipmentDetail,
  type ShipmentLine,
  errorText,
  lineName,
  useStoreStockChoices,
} from "../shipment-data"
import {
  type PreorderForm,
  type PreorderItem,
  configFrom,
  emptyPreorderForm,
  formFromItem,
  formProblems,
  markupValueFor,
  nairaToKobo,
  planState,
  switchValueMode,
  unitShippingMinor,
  watToday,
} from "./preorder-form"
import { PreorderPreview } from "./preorder-preview"
import { preorderBookingsHref } from "./use-preorder-params"

const WIDE = "sm:w-[min(1180px,96vw)] sm:max-w-[1180px]"
const naira = (minor: string | number) =>
  formatFinanceMoney(String(minor), "NGN")

function units(value: string) {
  const n = Number(value.trim())
  return value.trim() && Number.isInteger(n) && n > 0 ? n : null
}

/** One shipment line's preorder setup: form on the left, storefront preview on the right. */
export function PreorderSetup({
  detail,
  line,
  storeName,
  onBack,
}: {
  detail: ShipmentDetail
  line: ShipmentLine
  storeName: string
  onBack: () => void
}) {
  const trpc = useTRPC()
  const items = useQuery(
    trpc.preorders.items.queryOptions({ shipmentId: detail.id }),
  )
  const item =
    items.data?.items.find((i) => i.shipmentLineId === line.id) ?? null
  if (items.isPending)
    return (
      <SheetFrame
        title="Preorder"
        back={{ label: "Shipment", onClick: onBack }}
      >
        <p>Loading…</p>
      </SheetFrame>
    )
  return (
    <PreorderSetupForm
      key={item ? `${item.id}:${item.revision}` : "new"}
      detail={detail}
      line={line}
      item={item}
      storeName={storeName}
      onBack={onBack}
      loadError={items.isError ? errorText(items.error) : null}
    />
  )
}

function PreorderSetupForm({
  detail,
  line,
  item,
  storeName,
  onBack,
  loadError,
}: {
  detail: ShipmentDetail
  line: ShipmentLine
  item: PreorderItem | null
  storeName: string
  onBack: () => void
  loadError: string | null
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const today = useMemo(() => watToday(), [])
  const { choices } = useStoreStockChoices(detail.storeId ?? "")
  const offering =
    choices.find((c) => c.balanceSourceId === line.balanceSourceId)?.offering ??
    null
  const [form, setForm] = useState<PreorderForm>(() =>
    item
      ? formFromItem(item)
      : emptyPreorderForm({
          unitPriceMinor: null,
          expectedAt: detail.expectedAt,
          today,
        }),
  )
  // The Catalog price arrives after the stock choices load; use it once.
  const [pricedFromCatalog, setPricedFromCatalog] = useState(Boolean(item))
  if (!pricedFromCatalog && offering) {
    setPricedFromCatalog(true)
    if (!form.unitPrice)
      setForm((f) => ({
        ...f,
        unitPrice: String(offering.priceMinor / 100),
      }))
  }
  const [tab, setTab] = useState<"setup" | "preview">("setup")
  const [error, setError] = useState<string | null>(loadError)
  const [touched, setTouched] = useState(false)
  const set = (patch: Partial<PreorderForm>) =>
    setForm((f) => ({ ...f, ...patch }))

  const book = useQuery(trpc.finance.book.queryOptions())
  const banks = (book.data?.accounts ?? []).filter(
    (a) => a.purpose === "BANK" && !a.archivedAt && a.bankAccountNumber,
  )

  // Shipping suggestion from the line's freight, recalculated as inputs settle.
  const calcInput = useDeferredValue({
    minUnits: units(form.minUnits),
    maxUnits: units(form.maxUnits),
    plannedUnits: units(form.plannedUnits),
    markupKind: form.markupKind,
    markupValue: markupValueFor(form),
    fxBufferPercent: form.fxBufferPercent.trim() || "0",
  })
  const hasBasis = Boolean(
    calcInput.minUnits || calcInput.maxUnits || calcInput.plannedUnits,
  )
  const suggestion = useQuery({
    ...trpc.preorders.shippingSuggestion.queryOptions(
      {
        bookId: detail.bookId,
        shipmentId: detail.id,
        shipmentLineId: line.id,
        ...calcInput,
      },
      { enabled: form.shippingMode === "FIXED" && hasBasis, retry: false },
    ),
    placeholderData: (previous) => previous,
  })
  const s = hasBasis ? suggestion.data : undefined
  const suggested = s?.unitShippingMinor ?? null
  const shippingMinor = unitShippingMinor(form, suggested)
  const plan = planState(form, today)
  const problems = formProblems(form, {
    today,
    lineQuantity: Number(line.expectedQuantity) || null,
    suggested,
  })
  const valid = Object.keys(problems).length === 0
  const shown = (key: keyof typeof problems) =>
    touched || key === "plan" || key === "minUnits" || key === "maxUnits"
      ? problems[key]
      : undefined

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: trpc.preorders.pathKey() })
  const create = useMutation(trpc.preorders.createItem.mutationOptions())
  const update = useMutation(trpc.preorders.updateItem.mutationOptions())
  const open = useMutation(trpc.preorders.openItem.mutationOptions())
  const close = useMutation(trpc.preorders.closeItem.mutationOptions())
  const busy =
    create.isPending || update.isPending || open.isPending || close.isPending

  async function save(then?: "open") {
    setTouched(true)
    setError(null)
    if (!valid) return
    if (!item && !offering) {
      setError(
        "Choose this line’s stock item and price it in the Catalog first.",
      )
      return
    }
    try {
      const config = configFrom(form, {
        suggested,
        basis: s?.basis ?? null,
      })
      let saved = item
        ? await update.mutateAsync({
            itemId: item.id,
            expectedRevision: item.revision,
            ...config,
          })
        : await create.mutateAsync({
            bookId: detail.bookId,
            shipmentId: detail.id,
            shipmentLineId: line.id,
            offeringId: offering?.id ?? "",
            ...config,
          })
      if (then === "open")
        saved = await open.mutateAsync({
          itemId: saved.id,
          expectedRevision: saved.revision,
        })
      await refresh()
    } catch (failure) {
      setError(errorText(failure))
    }
  }

  async function closeBookings() {
    if (!item) return
    setError(null)
    try {
      await close.mutateAsync({
        itemId: item.id,
        expectedRevision: item.revision,
      })
      await refresh()
    } catch (failure) {
      setError(errorText(failure))
    }
  }

  const status = item?.status ?? "DRAFT"
  const live = status === "OPEN"
  const footer = (
    <>
      <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">
        {live
          ? "Live on the storefront"
          : status === "DRAFT"
            ? "Not on the storefront yet"
            : status === "CLOSED"
              ? "Bookings closed"
              : "Cancelled"}
      </span>
      {live ? (
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void closeBookings()}
          >
            Close bookings
          </Button>
          <Button disabled={busy} onClick={() => void save()}>
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </>
      ) : status === "DRAFT" ? (
        <>
          <Button variant="outline" disabled={busy} onClick={() => void save()}>
            Save draft
          </Button>
          <Button disabled={busy} onClick={() => void save("open")}>
            {busy ? "Saving…" : "Open for booking"}
          </Button>
        </>
      ) : status === "CLOSED" ? (
        <Button disabled={busy} onClick={() => void save("open")}>
          Reopen bookings
        </Button>
      ) : null}
    </>
  )

  const preview = (
    <PreorderPreview
      form={form}
      today={today}
      itemName={item?.itemName ?? lineName(line)}
      storeName={storeName}
      shippingMinor={shippingMinor}
      shippingMode={form.shippingMode}
      quota={item?.quota ?? null}
      expectedAt={detail.expectedAt}
    />
  )
  const firstWhen =
    form.paymentMode === "PAY_TO_BOOK" ? "at booking" : "after approval"
  const pct = form.valueMode === "PERCENT"
  const share = (value: string) => {
    if (!value.trim() || plan.unitPriceMinor <= 0) return ""
    if (pct)
      return naira(Math.round((plan.unitPriceMinor * Number(value)) / 100))
    const kobo = Number(nairaToKobo(value) ?? "0")
    return `${Math.round((kobo / plan.unitPriceMinor) * 1000) / 10}%`
  }
  const rows = [...form.rows, { date: "", value: "" }]
  const setRow = (index: number, patch: { date?: string; value?: string }) =>
    setForm((f) => {
      const next = [...f.rows]
      if (index === next.length) next.push({ date: "", value: "" })
      next[index] = { ...(next[index] ?? { date: "", value: "" }), ...patch }
      return { ...f, rows: next }
    })
  const planned = pct
    ? `${plan.planned / 100}%`
    : naira(Math.max(0, plan.planned))
  const remaining = pct ? `${plan.remaining / 100}%` : naira(plan.remaining)
  const lastDate = form.planKind === "PLAN" ? form.balanceDate : null
  const afterArrival =
    lastDate &&
    detail.expectedAt &&
    lastDate > new Date(detail.expectedAt).toISOString().slice(0, 10)

  const setup = (
    <div className="flex flex-col gap-7">
      {item && item.counts.placedUnits > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <span className="flex-1">
            {item.counts.placedUnits} units booked on plan v{item.plan.version}.
            Changes to price, shipping or plan apply to new bookings.
          </span>
          <a
            className="text-primary"
            href={preorderBookingsHref(detail.id, item.id)}
          >
            View bookings
          </a>
        </div>
      ) : null}

      <Block n={1} title="Limits and deadline">
        <div className="grid gap-3 sm:grid-cols-3">
          <ControlField
            label="Minimum to start"
            error={shown("minUnits")}
            description={
              !form.minUnits && !form.maxUnits ? "Optional" : undefined
            }
          >
            <Input
              inputMode="numeric"
              placeholder="Optional"
              value={form.minUnits}
              onChange={(e) => set({ minUnits: e.target.value })}
            />
          </ControlField>
          <ControlField
            label="Maximum"
            error={shown("maxUnits")}
            description={`Of ${line.expectedQuantity} on this shipment`}
          >
            <Input
              inputMode="numeric"
              placeholder="Optional"
              value={form.maxUnits}
              onChange={(e) => set({ maxUnits: e.target.value })}
            />
          </ControlField>
          <ControlField label="Book by" error={shown("deadlineDate")}>
            <div className="flex">
              <Input
                type="date"
                aria-label="Last day to book"
                className="min-w-0"
                value={form.deadlineDate}
                min={today}
                onChange={(e) => set({ deadlineDate: e.target.value })}
              />
              <Input
                type="time"
                aria-label="Time"
                className="w-24 shrink-0 border-l-0"
                value={form.deadlineTime}
                onChange={(e) => set({ deadlineTime: e.target.value })}
              />
            </div>
          </ControlField>
        </div>
      </Block>

      <Block n={2} title="How buyers book">
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              [
                "PAY_TO_BOOK",
                "Pay to book",
                "Buyer pays the first payment now. You verify the transfer.",
              ],
              [
                "VERIFY_THEN_PAY",
                "Verify then pay",
                "You approve each booking first, then the buyer pays.",
              ],
            ] as const
          ).map(([value, title, text]) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer gap-3 border p-3",
                form.paymentMode === value
                  ? "border-primary bg-primary/5"
                  : "border-border",
              )}
            >
              <input
                type="radio"
                name="preorder-payment-mode"
                className="mt-1 accent-primary"
                checked={form.paymentMode === value}
                onChange={() => set({ paymentMode: value })}
              />
              <span className="flex flex-col gap-1 text-sm">
                <b className="font-semibold">{title}</b>
                <span className="text-xs text-muted-foreground">{text}</span>
                {value === "PAY_TO_BOOK" && form.paymentMode === value ? (
                  <span className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    Hold place for
                    <Input
                      inputMode="numeric"
                      aria-label="Hold hours"
                      aria-invalid={Boolean(shown("holdHours"))}
                      className="h-8 w-16"
                      value={form.holdHours}
                      onChange={(e) => set({ holdHours: e.target.value })}
                    />
                    hours
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        <ControlField
          label="Bank account shown to buyers"
          description={
            banks.length
              ? undefined
              : "Add a bank account with its account number in Finance first."
          }
        >
          <Select
            value={form.bankAccountId}
            onChange={(e) => set({ bankAccountId: e.target.value })}
          >
            <option value="">Choose later</option>
            {banks.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.bankAccountNumber ? ` · ${a.bankAccountNumber}` : ""}
              </option>
            ))}
          </Select>
        </ControlField>
      </Block>

      <Block n={3} title="Price and shipping">
        <div className="grid gap-3 sm:grid-cols-2">
          <ControlField
            label="Item price per unit (₦)"
            error={shown("unitPrice")}
          >
            <Input
              inputMode="decimal"
              value={form.unitPrice}
              onChange={(e) => set({ unitPrice: e.target.value })}
            />
          </ControlField>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Shipping per unit</span>
            <Segmented
              label="Shipping per unit"
              value={form.shippingMode}
              options={[
                ["FIXED", "Fix now"],
                ["LATER", "Set later"],
              ]}
              onChange={(v) => set({ shippingMode: v })}
            />
          </div>
        </div>
        {form.shippingMode === "LATER" ? (
          <p className="border border-border p-3 text-sm text-muted-foreground">
            Buyers see “Shipping to be set — you’ll pay it once set”. Set it
            from Bookings when the freight is known; each buyer then owes unit
            shipping × units.
          </p>
        ) : (
          <div className="border border-border text-sm">
            <div className="grid gap-3 border-b border-border p-3 sm:grid-cols-3">
              <ControlField
                label="FX buffer (%)"
                description={
                  s
                    ? `Shipment freight ${s.freightCurrencyCode} ${s.freightAmount}`
                    : undefined
                }
              >
                <Input
                  inputMode="decimal"
                  value={form.fxBufferPercent}
                  onChange={(e) => set({ fxBufferPercent: e.target.value })}
                />
              </ControlField>
              {!form.minUnits && !form.maxUnits ? (
                <ControlField label="Planned units">
                  <Input
                    inputMode="numeric"
                    value={form.plannedUnits}
                    placeholder={line.expectedQuantity}
                    onChange={(e) => set({ plannedUnits: e.target.value })}
                  />
                </ControlField>
              ) : null}
            </div>
            <CalcRow
              label={`Freight for this line${Number(form.fxBufferPercent) ? ` + ${form.fxBufferPercent}% buffer` : ""}`}
              value={s ? naira(s.bufferedFreightMinor) : "—"}
            />
            <CalcRow
              label={`÷ ${s ? { MIN: "Minimum to start", MAX: "Maximum", PLANNED: "Planned units" }[s.basis] : "Units"}`}
              value={s ? `${s.basisUnits} units` : "—"}
            />
            <CalcRow
              strong
              label="Shipping cost per unit"
              value={s ? naira(s.costPerUnitMinor) : "—"}
            />
            {!hasBasis ? (
              <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                Enter a minimum, a maximum or planned units to split the
                freight.
              </p>
            ) : suggestion.isError ? (
              <p className="border-t border-border px-3 py-2 text-xs text-destructive">
                {errorText(suggestion.error)}
              </p>
            ) : null}
            <div className="grid gap-3 border-t border-border p-3 sm:grid-cols-2">
              <ControlField
                label="Markup"
                description={
                  s
                    ? `Markup ${s.markupPercent}% · margin ${s.marginPercent}%`
                    : undefined
                }
                afterControl={
                  <div>
                    <Segmented
                      label="Markup kind"
                      small
                      value={form.markupKind}
                      options={[
                        ["PERCENT", "%"],
                        ["AMOUNT", "₦"],
                      ]}
                      onChange={(v) => set({ markupKind: v, markupValue: "" })}
                    />
                  </div>
                }
              >
                <Input
                  inputMode="decimal"
                  value={form.markupValue}
                  onChange={(e) => set({ markupValue: e.target.value })}
                />
              </ControlField>
              <ControlField
                label="Your shipping price (₦)"
                error={shown("unitShipping")}
                description={
                  suggested
                    ? form.unitShipping
                      ? `Suggested ${naira(suggested)}`
                      : `Leave empty to use ${naira(suggested)}`
                    : undefined
                }
              >
                <Input
                  inputMode="decimal"
                  placeholder={suggested ? String(Number(suggested) / 100) : ""}
                  value={form.unitShipping}
                  onChange={(e) => set({ unitShipping: e.target.value })}
                />
              </ControlField>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border bg-muted px-3 py-2.5">
              <span>
                <b className="block font-semibold">Buyer pays per unit</b>
                <span className="text-xs text-muted-foreground">
                  {naira(plan.unitPriceMinor)} +{" "}
                  {shippingMinor ? naira(shippingMinor) : "—"} shipping
                </span>
              </span>
              <b className="text-base tabular-nums">
                {naira(plan.unitPriceMinor + Number(shippingMinor ?? 0))}
              </b>
            </div>
          </div>
        )}
      </Block>

      <Block
        n={4}
        title="Payment plan"
        aside={`On the item price · ${naira(plan.unitPriceMinor)} per unit`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            label="Plan kind"
            value={form.planKind}
            options={[
              ["FULL", "Full payment"],
              ["PLAN", "Payment plan"],
            ]}
            onChange={(v) => set({ planKind: v })}
          />
          {form.planKind === "PLAN" ? (
            <Segmented
              label="Plan values"
              small
              value={form.valueMode}
              options={[
                ["PERCENT", "%"],
                ["AMOUNT", "₦ per unit"],
              ]}
              onChange={(v) => setForm((f) => switchValueMode(f, v))}
            />
          ) : null}
        </div>
        {form.planKind === "FULL" ? (
          <div className="flex justify-between border border-border px-3 py-2.5 text-sm">
            <span>
              <b className="font-semibold">Full payment</b>{" "}
              <span className="text-muted-foreground">{firstWhen}</span>
            </span>
            <b className="tabular-nums">{naira(plan.unitPriceMinor)}</b>
          </div>
        ) : (
          <div className="border border-border text-sm">
            <PlanRow n={1} amount={share(form.deposit)}>
              <span className="font-semibold">Deposit · {firstWhen}</span>
              <Input
                inputMode="decimal"
                aria-label={`Deposit ${pct ? "percent" : "naira per unit"}`}
                value={form.deposit}
                onChange={(e) => set({ deposit: e.target.value })}
              />
            </PlanRow>
            {rows.map((row, index) => {
              const ghost = index === form.rows.length
              return (
                <PlanRow
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                  key={index}
                  n={index + 2}
                  amount={share(row.value)}
                  onRemove={
                    ghost
                      ? undefined
                      : () =>
                          set({
                            rows: form.rows.filter((_, i) => i !== index),
                          })
                  }
                >
                  <Input
                    type="date"
                    aria-label={`Payment ${index + 2} date`}
                    className={ghost ? "border-dashed" : undefined}
                    min={today}
                    value={row.date}
                    onChange={(e) => setRow(index, { date: e.target.value })}
                  />
                  <Input
                    inputMode="decimal"
                    aria-label={`Payment ${index + 2} ${pct ? "percent" : "naira per unit"}`}
                    className={ghost ? "border-dashed" : undefined}
                    placeholder={ghost ? "Add" : undefined}
                    value={row.value}
                    onChange={(e) => setRow(index, { value: e.target.value })}
                  />
                </PlanRow>
              )
            })}
            <PlanRow
              n={rows.length + 2}
              muted
              amount={
                plan.remaining > 0
                  ? pct
                    ? `${plan.remaining / 100}% · ${naira(Math.round((plan.unitPriceMinor * plan.remaining) / 10_000))}`
                    : naira(plan.remaining)
                  : "—"
              }
            >
              <Input
                type="date"
                aria-label="Balance date"
                min={today}
                value={form.balanceDate}
                onChange={(e) => set({ balanceDate: e.target.value })}
              />
              <span className="font-semibold">Balance</span>
            </PlanRow>
            <div className="grid grid-cols-3 border-t border-border">
              {[
                ["Planned", planned, false],
                ["Remaining to schedule", remaining, plan.remaining <= 0],
                [
                  "Paid in full by",
                  form.balanceDate
                    ? formatDate(`${form.balanceDate}T12:00:00Z`)
                    : "—",
                  false,
                ],
              ].map(([label, value, bad]) => (
                <div
                  key={label as string}
                  className="border-l border-border px-3 py-2 first:border-l-0"
                >
                  <span className="block text-xs text-muted-foreground">
                    {label as string}
                  </span>
                  <b
                    className={cn(
                      "tabular-nums",
                      bad ? "text-destructive" : undefined,
                    )}
                  >
                    {value as string}
                  </b>
                </div>
              ))}
            </div>
          </div>
        )}
        {problems.plan ? (
          <FormFeedback appearance="dashboard">{problems.plan}</FormFeedback>
        ) : afterArrival ? (
          <p className="border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            The balance is due after the expected arrival (
            {formatDate(detail.expectedAt ?? "")}).
          </p>
        ) : null}
        {form.shippingMode === "FIXED" && shippingMinor ? (
          <p className="text-xs text-muted-foreground">
            Shipping ({naira(shippingMinor)} per unit) is paid with the first
            payment.
          </p>
        ) : null}
      </Block>

      <Block n={5} title="Booking terms">
        <ControlField label="Terms buyers accept" error={shown("termsText")}>
          <Textarea
            rows={4}
            value={form.termsText}
            onChange={(e) => set({ termsText: e.target.value })}
          />
        </ControlField>
      </Block>

      {error ? (
        <FormFeedback appearance="dashboard">{error}</FormFeedback>
      ) : null}
    </div>
  )

  return (
    <SheetFrame
      title={`Preorder · ${item?.itemName ?? lineName(line)}`}
      description={`${detail.name} · ${line.expectedQuantity} expected`}
      back={{ label: detail.name, onClick: onBack }}
      header={
        <PreorderStatusPill status={status} version={item?.plan.version} />
      }
      popupClassName={WIDE}
      contentClassName="px-0 pb-0 lg:overflow-hidden"
      footer={footer}
    >
      <div
        className="flex border-b border-border px-6 lg:hidden"
        role="tablist"
      >
        {(
          [
            ["setup", "Setup"],
            ["preview", "Storefront preview"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={cn(
              "mr-5 border-b-2 py-2.5 text-sm font-semibold",
              tab === value
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground",
            )}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_380px]">
        <div
          className={cn(
            "px-6 pt-5 pb-6 lg:block lg:overflow-y-auto lg:border-r lg:border-border",
            tab === "setup" ? "block" : "hidden",
          )}
        >
          {setup}
        </div>
        <div
          className={cn(
            "flex-col items-center gap-3 bg-muted/60 px-6 py-5 lg:flex lg:overflow-y-auto",
            tab === "preview" ? "flex" : "hidden",
          )}
        >
          <p className="hidden self-stretch text-xs font-semibold tracking-wide text-muted-foreground uppercase lg:block">
            Storefront preview
          </p>
          {preview}
        </div>
      </div>
    </SheetFrame>
  )
}

export function PreorderStatusPill({
  status,
  version,
}: {
  status: "DRAFT" | "OPEN" | "CLOSED" | "CANCELLED"
  version?: number
}) {
  const label = {
    DRAFT: "Draft",
    OPEN: "Open",
    CLOSED: "Closed",
    CANCELLED: "Cancelled",
  }[status]
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center border px-2 py-0.5 text-xs font-semibold",
        status === "OPEN"
          ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400"
          : "border-border bg-muted text-muted-foreground",
      )}
    >
      {label}
      {status === "OPEN" && version ? ` · plan v${version}` : ""}
    </span>
  )
}

function Block({
  n,
  title,
  aside,
  children,
}: {
  n: number
  title: string
  aside?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <span className="inline-grid size-5 place-items-center bg-muted text-xs">
            {n}
          </span>
          {title}
        </h3>
        {aside ? (
          <span className="text-xs text-muted-foreground">{aside}</span>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  small,
}: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  small?: boolean
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a pressed-button group, not a fieldset
    <div
      role="group"
      aria-label={label}
      className="inline-flex w-fit gap-0.5 border border-border bg-muted p-0.5"
    >
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          className={cn(
            "font-semibold whitespace-nowrap",
            small ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm",
            value === v
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground",
          )}
          onClick={() => onChange(v)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function CalcRow({
  label,
  value,
  strong,
}: {
  label: string
  value: string
  strong?: boolean
}) {
  return (
    <div className="flex justify-between gap-3 border-t border-border px-3 py-2 first:border-t-0">
      <span className={strong ? "font-semibold" : "text-muted-foreground"}>
        {label}
      </span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  )
}

function PlanRow({
  n,
  amount,
  muted,
  onRemove,
  children,
}: {
  n: number
  amount: string
  muted?: boolean
  onRemove?: () => void
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[1fr_1fr_28px] items-center gap-2 border-t border-border px-3 py-2 first:border-t-0 sm:grid-cols-[20px_1.3fr_1fr_1fr_28px] sm:gap-3",
        muted ? "bg-muted" : undefined,
      )}
    >
      <span className="hidden text-center text-xs text-muted-foreground sm:block">
        {n}
      </span>
      {children}
      <span className="col-span-2 text-xs font-semibold tabular-nums sm:col-span-1 sm:text-right sm:text-sm">
        {amount}
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove payment ${n}`}
          className="grid size-7 place-items-center text-muted-foreground hover:text-foreground"
          onClick={onRemove}
        >
          ×
        </button>
      ) : (
        <span />
      )}
    </div>
  )
}
