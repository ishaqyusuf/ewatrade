"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import {
  Button,
  ControlField,
  Input,
  Select,
  Sheet,
  Textarea,
  buttonVariants,
  cn,
  toast,
} from "@ewatrade/ui"
import { parseFinanceMoney } from "@ewatrade/utils/finance-money"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { type ReactNode, useState } from "react"
import {
  type PreorderBooking,
  type PreorderItem,
  bookingChip,
  commandId,
  dayText,
  isLive,
  naira,
  primaryAction,
  reminderText,
  suggestedTransferMinor,
  whatsappNumber,
} from "./preorder-format"
import { STAGES, type Stage, ToneBadge, itemLabel } from "./preorder-ui"
import { type PreorderSheet, usePreorderParams } from "./use-preorder-params"

type Book = NonNullable<RouterOutputs["finance"]["book"]>
type Review = RouterOutputs["preorders"]["reviews"]["reviews"][number]
type Update = RouterOutputs["preorders"]["shipmentUpdates"]["updates"][number]
type StoreSummary = { id: string; name: string }

const box = "rounded-[var(--ui-radius-control)] border border-border"
const LINE_LABEL: Record<string, string> = {
  FULL: "Full payment",
  DEPOSIT: "Deposit",
  INSTALMENT: "Instalment",
  BALANCE: "Balance",
  SHIPPING: "Shipping",
}
const LINE_TONE = {
  PAID: "ok",
  DUE: "warn",
  OVERDUE: "bad",
  UPCOMING: "neutral",
} as const

function todayWat() {
  return new Date(Date.now() + 3_600_000).toISOString().slice(0, 10)
}
function watNoon(day: string) {
  return new Date(`${day}T12:00:00+01:00`)
}
function minorInput(value: string) {
  return parseFinanceMoney(value.replace(/[,₦\s]/g, ""))
}
function majorText(minor: bigint) {
  const whole = minor / 100n
  const kobo = minor % 100n
  return kobo
    ? `${whole}.${kobo.toString().padStart(2, "0")}`
    : whole.toString()
}
function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong."
}

/** Every preorder sheet, driven by `?sheet=` and `?booking=`. */
export function PreorderSheets(props: {
  book: Book
  store: StoreSummary
  shipmentId: string
  shipmentName: string
  item: PreorderItem
  items: PreorderItem[]
  bookings: PreorderBooking[]
  reviews: Review[]
  stage: Stage | null
  estimate: Date | string | null
  updates: Update[]
}) {
  const { sheet, booking: bookingId, setParams } = usePreorderParams()
  const booking = props.bookings.find((b) => b.id === bookingId) ?? null
  const close = () => void setParams({ sheet: null, booking: null })
  const go = (next: PreorderSheet) => void setParams({ sheet: next })
  const needsBooking: PreorderSheet[] = [
    "booking",
    "transfer",
    "approve",
    "cancel",
    "refund",
    "remind",
  ]
  let content: ReactNode = null
  if (sheet && needsBooking.includes(sheet) && !booking)
    content = (
      <SheetFrame
        title="Booking not found"
        description="It may belong to another item."
      >
        <p className="text-sm text-muted-foreground">
          Pick it from the list again.
        </p>
      </SheetFrame>
    )
  else if (sheet === "booking" && booking)
    content = <BookingSheet {...props} booking={booking} onGo={go} />
  else if (sheet === "transfer" && booking)
    content = (
      <TransferSheet
        {...props}
        booking={booking}
        onDone={close}
        onBack={() => go("booking")}
      />
    )
  else if (sheet === "approve" && booking)
    content = <ApproveSheet {...props} booking={booking} onDone={close} />
  else if (sheet === "cancel" && booking)
    content = (
      <CancelSheet
        {...props}
        booking={booking}
        onDone={close}
        onBack={() => go("booking")}
      />
    )
  else if (sheet === "refund" && booking)
    content = <RefundSheet {...props} booking={booking} onDone={close} />
  else if (sheet === "remind" && booking)
    content = <RemindSheet {...props} booking={booking} />
  else if (sheet === "review") content = <ReviewSheet {...props} />
  else if (sheet === "shipping")
    content = <ShippingSheet {...props} onDone={close} />
  else if (sheet === "progress")
    content = <ProgressSheet {...props} onDone={close} />
  else if (sheet === "close") content = <CloseSheet {...props} onDone={close} />
  else if (sheet === "convert")
    content = <ConvertSheet {...props} onDone={close} />
  return (
    <Sheet
      open={Boolean(sheet)}
      onOpenChange={(open) => (open ? null : close())}
    >
      {sheet ? content : null}
    </Sheet>
  )
}

function useRefresh() {
  const trpc = useTRPC()
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: trpc.preorders.pathKey() })
}

function bankAccounts(book: Book) {
  return book.accounts.filter((a) => a.purpose === "BANK" && !a.archivedAt)
}

function AccountSelect({
  book,
  value,
  onChange,
}: {
  book: Book
  value: string
  onChange: (id: string) => void
}) {
  const accounts = bankAccounts(book)
  return (
    <ControlField
      label="Received in"
      description={
        accounts.length ? undefined : "Add a bank account in Finance first."
      }
    >
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose bank account…</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
    </ControlField>
  )
}

function Kv({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className={cn(box, "divide-y divide-border text-sm")}>
      {rows.map(([k, v], i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static rows
        <div key={i} className="flex justify-between gap-4 px-3 py-2">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function BookingSheet({
  booking: b,
  item,
  onGo,
}: {
  booking: PreorderBooking
  item: PreorderItem
  onGo: (s: PreorderSheet) => void
}) {
  const cur = b.currencyCode
  const action = primaryAction(b)
  const live = isLive(b)
  const balance = BigInt(b.money.balanceMinor)
  return (
    <SheetFrame
      title={`${b.customerName} · ${b.reference}`}
      description={`${itemLabel(item)} · ${b.quantity} ${b.quantity === 1 ? "unit" : "units"} · ${b.customerPhone}`}
      footer={
        <>
          {live ? (
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={() => onGo("cancel")}
            >
              {b.status === "AWAITING_APPROVAL" ? "Decline" : "Cancel booking"}
            </Button>
          ) : null}
          {live && balance > 0n && b.status !== "AWAITING_APPROVAL" ? (
            <Button variant="outline" onClick={() => onGo("remind")}>
              WhatsApp reminder
            </Button>
          ) : null}
          {action && action[0] !== "remind" ? (
            <Button onClick={() => onGo(action[0])}>{action[1]}</Button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-5">
        <div className="flex flex-wrap gap-2">
          <ToneBadge value={bookingChip(b)} />
          <ToneBadge
            value={[
              item.paymentMode === "PAY_TO_BOOK"
                ? "Pay to book"
                : "Verify then pay",
              "neutral",
            ]}
          />
        </div>
        <Kv
          rows={[
            ["Total", naira(b.money.totalMinor, cur)],
            ["Paid", naira(b.money.paidMinor, cur)],
            ["Balance", naira(balance > 0n ? balance : 0n, cur)],
            ["Terms accepted", dayText(b.termsAcceptedAt)],
            ...(b.holdExpiresAt && b.status === "HELD"
              ? ([
                  [
                    "Hold ends",
                    new Date(b.holdExpiresAt).toLocaleString("en-GB", {
                      timeZone: "Africa/Lagos",
                      dateStyle: "medium",
                      timeStyle: "short",
                    }),
                  ],
                ] as [ReactNode, ReactNode][])
              : []),
          ]}
        />
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">Payment schedule</h3>
          <ul className={cn(box, "divide-y divide-border text-sm")}>
            {b.money.lines.map((line) => (
              <li
                key={line.key}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="font-medium">
                    {LINE_LABEL[line.kind] ?? line.kind}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    {line.atBooking
                      ? "At booking"
                      : dayText(line.dueDate ?? line.dueAt)}
                  </span>
                </span>
                <span className="tabular-nums">
                  {naira(line.amountMinor, cur)}
                </span>
                <ToneBadge
                  value={[
                    line.status === "PAID"
                      ? "Paid"
                      : line.status === "DUE"
                        ? "Due"
                        : line.status === "OVERDUE"
                          ? "Overdue"
                          : "Upcoming",
                    LINE_TONE[line.status],
                  ]}
                />
              </li>
            ))}
            {b.money.shippingPending ? (
              <li className="px-3 py-2.5 text-muted-foreground">
                Shipping is added once you set it.
              </li>
            ) : null}
          </ul>
        </section>
        {b.payments.length ? (
          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Transfers</h3>
            <ul className={cn(box, "divide-y divide-border text-sm")}>
              {b.payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    {dayText(p.receivedAt)}
                    {p.reference ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · {p.reference}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular-nums">
                    {naira(p.amountMinor, cur)}
                  </span>
                  {p.status === "REFUNDED" ? (
                    <ToneBadge value={["Refunded", "neutral"]} />
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function TransferSheet({
  book,
  booking: b,
  onDone,
  onBack,
}: {
  book: Book
  booking: PreorderBooking
  onDone: () => void
  onBack: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const accounts = bankAccounts(book)
  const [amount, setAmount] = useState(majorText(suggestedTransferMinor(b)))
  const [day, setDay] = useState(todayWat())
  const [account, setAccount] = useState(
    accounts.length === 1 ? (accounts[0]?.id ?? "") : "",
  )
  const [reference, setReference] = useState("")
  const [seen, setSeen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<string | null>(null)
  const [cmd] = useState(() => commandId("preorder-transfer"))
  const record = useMutation(trpc.preorders.recordTransfer.mutationOptions())
  const held = b.status === "HELD"
  async function save(confirmDuplicate = false) {
    setError(null)
    let amountMinor: string
    try {
      amountMinor = minorInput(amount)
    } catch (e) {
      return setError(message(e))
    }
    if (!account) return setError("Choose the bank account it arrived in.")
    if (!seen) return setError("Tick that you’ve seen this money in your bank.")
    try {
      const result = await record.mutateAsync({
        bookingId: b.id,
        clientCommandId: cmd,
        amountMinor,
        receivedAt: watNoon(day),
        moneyAccountId: account,
        reference: reference.trim() || undefined,
        confirmDuplicate,
      })
      if (result.outcome === "DUPLICATE") return setDuplicate(result.message)
      await refresh()
      toast.success(
        result.outcome === "REVIEW"
          ? "This booking can’t take money now, so the transfer went to review."
          : `Transfer recorded on ${b.reference}.`,
      )
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title={held ? "Verify transfer" : "Record transfer"}
      description={`${b.customerName} · ${b.reference} · balance ${naira(b.money.balanceMinor, b.currencyCode)}`}
      back={{ label: "Booking", onClick: onBack }}
      footer={
        <>
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          {duplicate ? (
            <Button disabled={record.isPending} onClick={() => void save(true)}>
              Record anyway
            </Button>
          ) : (
            <Button disabled={record.isPending} onClick={() => void save()}>
              {held ? "Verify and keep place" : "Record transfer"}
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-4">
        <ControlField label="Amount received">
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </ControlField>
        <ControlField label="Date in your bank">
          <Input
            type="date"
            max={todayWat()}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </ControlField>
        <AccountSelect book={book} value={account} onChange={setAccount} />
        <ControlField label="Bank reference">
          <Input
            placeholder="Optional"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </ControlField>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={seen}
            onChange={(e) => setSeen(e.target.checked)}
          />
          I’ve seen this money in my bank account.
        </label>
        <p className="rounded-[var(--ui-radius-control)] bg-muted px-3 py-2 text-sm text-muted-foreground">
          Kept as an advance for {b.reference} only.
        </p>
        {duplicate ? (
          <FormFeedback appearance="dashboard">{duplicate}</FormFeedback>
        ) : null}
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function ApproveSheet({
  item,
  booking: b,
  onDone,
}: {
  item: PreorderItem
  booking: PreorderBooking
  onDone: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const approve = useMutation(trpc.preorders.approveBooking.mutationOptions())
  const decline = useMutation(trpc.preorders.cancelBooking.mutationOptions())
  const [error, setError] = useState<string | null>(null)
  const busy = approve.isPending || decline.isPending
  async function run(kind: "approve" | "decline") {
    setError(null)
    try {
      if (kind === "approve")
        await approve.mutateAsync({
          bookingId: b.id,
          expectedRevision: b.revision,
        })
      else
        await decline.mutateAsync({
          bookingId: b.id,
          expectedRevision: b.revision,
          reason: "Declined by the business",
        })
      await refresh()
      toast.success(
        kind === "approve"
          ? `${b.customerName} can pay now.`
          : "Booking declined.",
      )
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title="Approve booking"
      description={`${b.customerName} · ${b.reference}`}
      footer={
        <>
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={busy}
            onClick={() => void run("decline")}
          >
            Decline
          </Button>
          <Button disabled={busy} onClick={() => void run("approve")}>
            Approve
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Kv
          rows={[
            ["Item", itemLabel(item)],
            ["Units", b.quantity],
            ["Total", naira(b.money.totalMinor, b.currencyCode)],
            ["First payment", naira(b.money.atBookingMinor, b.currencyCode)],
            ["Places left", item.quota.placesLeft ?? "No limit"],
            ["Phone", b.customerPhone],
          ]}
        />
        <p className="text-sm text-muted-foreground">
          The place stays held while they pay.
        </p>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function CancelSheet({
  booking: b,
  onDone,
  onBack,
}: {
  booking: PreorderBooking
  onDone: () => void
  onBack: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const cancel = useMutation(trpc.preorders.cancelBooking.mutationOptions())
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const paid = BigInt(b.money.paidMinor) > 0n
  async function run() {
    setError(null)
    if (!reason.trim()) return setError("Say why it’s cancelled.")
    try {
      await cancel.mutateAsync({
        bookingId: b.id,
        expectedRevision: b.revision,
        reason: reason.trim(),
      })
      await refresh()
      toast.success(
        paid ? "Booking cancelled. Refund is due." : "Booking cancelled.",
      )
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title={
        b.status === "AWAITING_APPROVAL" ? "Decline booking" : "Cancel booking"
      }
      description={`${b.customerName} · ${b.reference}`}
      back={{ label: "Booking", onClick: onBack }}
      footer={
        <>
          <Button variant="outline" onClick={onBack}>
            Keep booking
          </Button>
          <Button
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() => void run()}
          >
            {b.status === "AWAITING_APPROVAL" ? "Decline" : "Cancel booking"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm">
          {paid
            ? `They’ve paid ${naira(b.money.paidMinor, b.currencyCode)}. The booking moves to Refund due.`
            : "Nothing paid. The place goes back on sale."}
        </p>
        <ControlField label="Reason">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Buyer asked to cancel"
          />
        </ControlField>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function RefundSheet({
  book,
  booking: b,
  onDone,
}: {
  book: Book
  booking: PreorderBooking
  onDone: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const accounts = bankAccounts(book)
  const refund = useMutation(trpc.preorders.recordRefund.mutationOptions())
  const [account, setAccount] = useState(
    accounts.length === 1 ? (accounts[0]?.id ?? "") : "",
  )
  const [day, setDay] = useState(todayWat())
  const [method, setMethod] = useState<"BANK_TRANSFER" | "CASH" | "OTHER">(
    "BANK_TRANSFER",
  )
  const [reference, setReference] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [cmd] = useState(() => commandId("preorder-refund"))
  const owed = b.payments.reduce(
    (sum, p) =>
      sum +
      BigInt(p.amountMinor) -
      BigInt(p.refundedMinor) -
      BigInt(p.appliedMinor),
    0n,
  )
  async function run() {
    setError(null)
    if (!account) return setError("Choose the account the refund left from.")
    try {
      await refund.mutateAsync({
        bookingId: b.id,
        clientCommandId: cmd,
        moneyAccountId: account,
        method,
        reference: reference.trim() || undefined,
        effectiveAt: watNoon(day),
      })
      await refresh()
      toast.success("Refund recorded.")
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title="Record refund"
      description={`${b.customerName} · ${b.reference}`}
      footer={
        <>
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button
            disabled={refund.isPending || b.status !== "REFUND_PENDING"}
            onClick={() => void run()}
          >
            Record refund
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Kv rows={[["Refund", naira(owed > 0n ? owed : 0n, b.currencyCode)]]} />
        <ControlField label="How it was sent">
          <Select
            value={method}
            onChange={(e) => setMethod(e.target.value as typeof method)}
          >
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="CASH">Cash</option>
            <option value="OTHER">Other</option>
          </Select>
        </ControlField>
        <AccountSelect book={book} value={account} onChange={setAccount} />
        <ControlField label="Date sent">
          <Input
            type="date"
            max={todayWat()}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </ControlField>
        <ControlField label="Bank reference">
          <Input
            placeholder="Optional"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </ControlField>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function RemindSheet({
  store,
  item,
  booking: b,
}: {
  store: StoreSummary
  item: PreorderItem
  booking: PreorderBooking
}) {
  const [text, setText] = useState(() =>
    reminderText({
      booking: b,
      itemName: itemLabel(item),
      businessName: store.name,
    }),
  )
  const href = `https://wa.me/${whatsappNumber(b.customerPhone)}?text=${encodeURIComponent(text)}`
  return (
    <SheetFrame
      title="WhatsApp reminder"
      description={`${b.customerName} · ${b.customerPhone}`}
      footer={
        <>
          <Button
            variant="outline"
            onClick={() =>
              void navigator.clipboard.writeText(text).then(
                () => toast.success("Message copied."),
                () => toast.error("Copy didn’t work. Select the text instead."),
              )
            }
          >
            Copy
          </Button>
          <a
            className={buttonVariants()}
            href={href}
            target="_blank"
            rel="noreferrer"
          >
            Open WhatsApp
          </a>
        </>
      }
    >
      <ControlField label="Message">
        <Textarea
          rows={12}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </ControlField>
    </SheetFrame>
  )
}

function ReviewSheet({
  book,
  bookings,
  reviews,
  items,
}: {
  book: Book
  bookings: PreorderBooking[]
  reviews: Review[]
  items: PreorderItem[]
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const accounts = bankAccounts(book)
  const [account, setAccount] = useState(
    accounts.length === 1 ? (accounts[0]?.id ?? "") : "",
  )
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [dupe, setDupe] = useState<{
    reviewId: string
    text: string
    cmd: string
  } | null>(null)
  const assign = useMutation(trpc.preorders.assignReview.mutationOptions())
  const dismiss = useMutation(trpc.preorders.dismissReview.mutationOptions())
  const choices = bookings.filter((b) => isLive(b) || b.status === "EXPIRED")
  const itemName = (id: string | null) => {
    const found = items.find((i) => i.id === id)
    return found ? itemLabel(found) : null
  }
  async function match(review: Review, confirmDuplicate = false) {
    setError(null)
    const bookingId = picked[review.id] ?? review.bookingId ?? ""
    if (!bookingId) return setError("Choose a booking first.")
    if (!account) return setError("Choose the bank account it arrived in.")
    const cmd =
      dupe?.reviewId === review.id ? dupe.cmd : commandId("preorder-review")
    try {
      const result = await assign.mutateAsync({
        reviewId: review.id,
        bookingId,
        moneyAccountId: account,
        clientCommandId: cmd,
        confirmDuplicate,
      })
      if (result.outcome === "DUPLICATE")
        return setDupe({ reviewId: review.id, text: result.message, cmd })
      setDupe(null)
      await refresh()
      toast.success("Transfer matched.")
    } catch (e) {
      setError(message(e))
    }
  }
  async function drop(review: Review) {
    setError(null)
    try {
      await dismiss.mutateAsync({
        reviewId: review.id,
        note: "Not a preorder payment",
      })
      await refresh()
      toast.success("Removed from review.")
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title="Transfers to review"
      description={`${reviews.length} not matched to a booking`}
    >
      <div className="grid gap-4">
        {reviews.length ? (
          <AccountSelect book={book} value={account} onChange={setAccount} />
        ) : null}
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
        {reviews.length ? (
          reviews.map((r) => (
            <div key={r.id} className={cn(box, "grid gap-3 p-3")}>
              <div className="flex items-center justify-between gap-3">
                <b className="tabular-nums">
                  {naira(r.amountMinor, book.currencyCode)}
                </b>
                <ToneBadge
                  value={
                    r.reason === "LATE"
                      ? ["Late", "warn"]
                      : ["Unmatched", "neutral"]
                  }
                />
              </div>
              <p className="text-sm text-muted-foreground">
                {[
                  r.payerName,
                  dayText(r.receivedAt),
                  r.reference ? `“${r.reference}”` : null,
                  itemName(r.itemId),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <Select
                aria-label="Booking"
                value={picked[r.id] ?? r.bookingId ?? ""}
                onChange={(e) =>
                  setPicked((p) => ({ ...p, [r.id]: e.target.value }))
                }
              >
                <option value="">Choose booking…</option>
                {choices.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.reference} · {b.customerName} ·{" "}
                    {naira(b.money.balanceMinor, b.currencyCode)} due
                  </option>
                ))}
              </Select>
              {dupe?.reviewId === r.id ? (
                <FormFeedback appearance="dashboard">{dupe.text}</FormFeedback>
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={dismiss.isPending}
                  onClick={() => void drop(r)}
                >
                  Not a preorder payment
                </Button>
                <Button
                  size="sm"
                  disabled={assign.isPending}
                  onClick={() => void match(r, dupe?.reviewId === r.id)}
                >
                  {dupe?.reviewId === r.id ? "Match anyway" : "Match"}
                </Button>
              </div>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            All transfers are matched.
          </p>
        )}
        {reviews.length ? (
          <p className="text-xs text-muted-foreground">
            Bookings listed are from the item you have open.
          </p>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function ShippingSheet({
  item,
  onDone,
}: { item: PreorderItem; onDone: () => void }) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const set = useMutation(trpc.preorders.setShipping.mutationOptions())
  const [unit, setUnit] = useState("")
  const [due, setDue] = useState("")
  const [error, setError] = useState<string | null>(null)
  let unitMinor: bigint | null = null
  try {
    unitMinor = unit ? BigInt(minorInput(unit)) : null
  } catch {
    unitMinor = null
  }
  const units = item.counts.placedUnits
  async function run() {
    setError(null)
    if (unitMinor == null) return setError("Enter shipping per unit.")
    if (!due) return setError("Pick the date buyers pay it by.")
    try {
      const result = await set.mutateAsync({
        itemId: item.id,
        expectedRevision: item.revision,
        unitShippingMinor: unitMinor.toString(),
        dueDate: due,
      })
      await refresh()
      toast.success(`Shipping added to ${result.bookingsUpdated} bookings.`)
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title="Set shipping"
      description={itemLabel(item)}
      footer={
        <>
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button disabled={set.isPending} onClick={() => void run()}>
            Add to {item.counts.liveBookings} bookings
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <ControlField label="Shipping per unit">
          <Input
            inputMode="decimal"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="e.g. 4500"
          />
        </ControlField>
        <ControlField label="Buyers pay it by">
          <Input
            type="date"
            min={todayWat()}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </ControlField>
        <Kv
          rows={[
            ["Bookings", item.counts.liveBookings],
            ["Units", units],
            [
              "Adds in total",
              unitMinor == null
                ? "—"
                : naira(unitMinor * BigInt(units), item.currencyCode),
            ],
          ]}
        />
        <p className="text-sm text-muted-foreground">
          You can set it once. Buyers see it on their booking page.
        </p>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function ProgressSheet({
  book,
  shipmentId,
  stage,
  estimate,
  updates,
  onDone,
}: {
  book: Book
  shipmentId: string
  stage: Stage | null
  estimate: Date | string | null
  updates: Update[]
  onDone: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const add = useMutation(trpc.preorders.addShipmentUpdate.mutationOptions())
  const at = stage ? STAGES.findIndex((s) => s[0] === stage) : -1
  const [next, setNext] = useState<Stage>(
    STAGES[Math.min(at + 1, 2)]?.[0] ?? "IN_PRODUCTION",
  )
  const [est, setEst] = useState(
    estimate ? new Date(estimate).toISOString().slice(0, 10) : "",
  )
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setError(null)
    try {
      await add.mutateAsync({
        bookId: book.id,
        shipmentId,
        stage: next,
        estimatedArrivalAt:
          est && next !== "ARRIVED" ? watNoon(est) : undefined,
        note: note.trim() || undefined,
      })
      await refresh()
      toast.success("Progress updated.")
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <SheetFrame
      title="Shipment progress"
      description="Buyers see this on their booking page."
      footer={
        <>
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button disabled={add.isPending} onClick={() => void run()}>
            Save update
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Stage</legend>
          {STAGES.map(([key, label], index) => (
            <label
              key={key}
              className={cn(
                box,
                "flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm has-[:checked]:border-foreground has-[:checked]:ring-1 has-[:checked]:ring-foreground",
              )}
            >
              <input
                type="radio"
                name="stage"
                className="accent-primary"
                checked={next === key}
                onChange={() => setNext(key)}
              />
              <span className="font-medium">{label}</span>
              {index < at ? (
                <span className="text-muted-foreground">· done</span>
              ) : index === at ? (
                <span className="text-muted-foreground">· now</span>
              ) : null}
            </label>
          ))}
        </fieldset>
        {next !== "ARRIVED" ? (
          <ControlField label="Estimated arrival">
            <Input
              type="date"
              value={est}
              onChange={(e) => setEst(e.target.value)}
            />
          </ControlField>
        ) : null}
        <ControlField label="Note for buyers">
          <Input
            placeholder="Optional, e.g. Left Guangzhou port"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </ControlField>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
        {updates.length ? (
          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">History</h3>
            <ul className="grid gap-2 text-sm">
              {updates.map((u) => (
                <li key={u.id} className="flex gap-3">
                  <span className="w-16 shrink-0 text-muted-foreground tabular-nums">
                    {dayText(u.createdAt, false)}
                  </span>
                  <span>
                    {STAGES.find((s) => s[0] === u.stage)?.[1] ?? u.stage}
                    {u.estimatedArrivalAt ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · est. {dayText(u.estimatedArrivalAt, false)}
                      </span>
                    ) : null}
                    {u.note ? (
                      <span className="text-muted-foreground"> · {u.note}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </SheetFrame>
  )
}

function CloseSheet({
  item,
  onDone,
}: { item: PreorderItem; onDone: () => void }) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const closeItem = useMutation(trpc.preorders.closeItem.mutationOptions())
  const cancelItem = useMutation(trpc.preorders.cancelItem.mutationOptions())
  const [kind, setKind] = useState<"close" | "cancel">("close")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const busy = closeItem.isPending || cancelItem.isPending
  async function run() {
    setError(null)
    try {
      if (kind === "close")
        await closeItem.mutateAsync({
          itemId: item.id,
          expectedRevision: item.revision,
          reason: reason.trim() || undefined,
        })
      else {
        if (!reason.trim())
          return setError("Say why the item is cancelled. Buyers see it.")
        await cancelItem.mutateAsync({
          itemId: item.id,
          expectedRevision: item.revision,
          reason: reason.trim(),
        })
      }
      await refresh()
      toast.success(kind === "close" ? "Bookings closed." : "Item cancelled.")
      onDone()
    } catch (e) {
      setError(message(e))
    }
  }
  const options = [
    ["close", "Stop new bookings", "Current bookings carry on."],
    [
      "cancel",
      "Cancel this item",
      "Unpaid bookings are cancelled; paid ones move to Refund due.",
    ],
  ] as const
  return (
    <SheetFrame
      title="Close or cancel"
      description={itemLabel(item)}
      footer={
        <>
          <Button variant="outline" onClick={onDone}>
            Back
          </Button>
          <Button
            variant={kind === "cancel" ? "destructive" : "default"}
            disabled={busy}
            onClick={() => void run()}
          >
            {kind === "close" ? "Stop bookings" : "Cancel item"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <fieldset className="grid gap-2">
          <legend className="sr-only">Action</legend>
          {options.map(([key, label, hint]) => (
            <label
              key={key}
              className={cn(
                box,
                "flex cursor-pointer items-start gap-3 p-3 text-sm has-[:checked]:border-foreground has-[:checked]:ring-1 has-[:checked]:ring-foreground",
              )}
            >
              <input
                type="radio"
                name="close"
                className="mt-0.5 accent-primary"
                checked={kind === key}
                onChange={() => setKind(key)}
              />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="text-muted-foreground">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <ControlField
          label={kind === "cancel" ? "Reason" : "Reason (optional)"}
        >
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </ControlField>
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}

const BLOCK_TEXT: Record<string, string> = {
  NOT_ACTIVE: "Not active",
  SHIPPING_NOT_SET: "Shipping not set",
  NOT_ARRIVED: "Stock not arrived",
  STOCK_NOT_MAPPED: "Line not linked to stock",
  NO_CUSTOMER: "No customer record",
}
const OUTCOME: Record<string, [string, "ok" | "neutral" | "warn" | "bad"]> = {
  CONVERTED: ["Order created", "ok"],
  ALREADY_CONVERTED: ["Already an order", "neutral"],
  SKIPPED: ["Skipped", "warn"],
  FAILED: ["Failed", "bad"],
}
type ConvertResult =
  RouterOutputs["preorders"]["convertBookings"]["results"][number]

function ConvertSheet({
  item,
  shipmentId,
  onDone,
}: {
  item: PreorderItem
  shipmentId: string
  onDone: () => void
}) {
  const trpc = useTRPC()
  const refresh = useRefresh()
  const review = useQuery(
    trpc.preorders.conversionReview.queryOptions({ itemId: item.id }),
  )
  const convert = useMutation(trpc.preorders.convertBookings.mutationOptions())
  const [confirming, setConfirming] = useState(false)
  const [results, setResults] = useState<ConvertResult[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cur = item.currencyCode
  const rows = review.data?.bookings ?? []
  const ready = rows.filter((b) => b.eligible)
  const eligible = ready.slice(0, 200)
  const blocked = rows.filter((b) => !b.eligible)
  async function run() {
    setError(null)
    try {
      const out = await convert.mutateAsync({
        itemId: item.id,
        bookingIds: eligible.map((b) => b.bookingId),
      })
      setResults(out.results)
      setConfirming(false)
      await Promise.all([refresh(), review.refetch()])
      const made = out.results.filter((r) => r.outcome === "CONVERTED").length
      toast.success(made === 1 ? "1 order created." : `${made} orders created.`)
    } catch (e) {
      setError(message(e))
    }
  }
  let footer: ReactNode
  if (results)
    footer = (
      <>
        {eligible.length > 0 && (
          <Button variant="outline" onClick={() => setResults(null)}>
            Review remaining bookings
          </Button>
        )}
        <Button onClick={onDone}>Done</Button>
      </>
    )
  else if (confirming)
    footer = (
      <>
        <Button variant="outline" onClick={() => setConfirming(false)}>
          Back
        </Button>
        <Button disabled={convert.isPending} onClick={() => void run()}>
          {convert.isPending
            ? "Converting…"
            : `Yes, create ${eligible.length} ${eligible.length === 1 ? "order" : "orders"}`}
        </Button>
      </>
    )
  else
    footer = (
      <>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={!eligible.length} onClick={() => setConfirming(true)}>
          Convert {eligible.length}{" "}
          {eligible.length === 1 ? "booking" : "bookings"}
        </Button>
      </>
    )
  return (
    <SheetFrame
      title="Convert to orders"
      description={itemLabel(item)}
      footer={footer}
    >
      <div className="grid gap-4">
        {review.isError ? (
          <FormFeedback appearance="dashboard">
            {review.error.message}
          </FormFeedback>
        ) : !review.data ? (
          <output aria-live="polite" className="text-sm text-muted-foreground">
            Checking bookings…
          </output>
        ) : results ? (
          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Results</h3>
            <ul className={cn(box, "divide-y divide-border text-sm")}>
              {results.map((r) => {
                const tone = OUTCOME[r.outcome] ?? [r.outcome, "neutral"]
                return (
                  <li key={r.bookingId} className="grid gap-0.5 px-3 py-2.5">
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 font-medium">
                        {r.reference}
                        {r.orderNumber ? (
                          <span className="whitespace-nowrap text-muted-foreground">
                            {" "}
                            → {r.orderNumber}
                          </span>
                        ) : null}
                      </span>
                      {r.appliedMinor && r.appliedMinor !== "0" ? (
                        <span className="tabular-nums text-muted-foreground">
                          {naira(r.appliedMinor, cur)} applied
                        </span>
                      ) : null}
                      <ToneBadge value={tone} />
                    </span>
                    {r.message && r.outcome !== "CONVERTED" ? (
                      <span className="text-muted-foreground">{r.message}</span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : (
          <>
            <Kv
              rows={[
                ["Units received", review.data.receivedUnits],
                ["Already converted", review.data.convertedUnits],
                ["Received, not yet allocated", review.data.unallocatedUnits],
                [
                  ready.length > eligible.length
                    ? `Next batch of ${ready.length} ready bookings`
                    : "Ready to convert",
                  `${eligible.length} ${eligible.length === 1 ? "booking" : "bookings"}`,
                ],
              ]}
            />
            {!review.data.receivedUnits ? (
              <div className="flex flex-wrap items-center gap-3 rounded-[var(--ui-radius-control)] border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200">
                <span className="min-w-0 flex-1">
                  Record what arrived on the shipment first.
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  render={
                    <Link
                      href={`/inventory/shipments?shipment=${shipmentId}`}
                    />
                  }
                >
                  Open shipment
                </Button>
              </div>
            ) : null}
            {confirming ? (
              <p className="text-sm">
                This creates {eligible.length}{" "}
                {eligible.length === 1 ? "order" : "orders"} and moves each
                buyer’s payments onto it. Orders can’t be dispatched until fully
                paid.
              </p>
            ) : null}
            {rows.length ? (
              <ul className={cn(box, "divide-y divide-border text-sm")}>
                {[...eligible, ...blocked].map((b) => (
                  <li
                    key={b.bookingId}
                    className="flex items-center gap-3 px-3 py-2.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{b.customerName}</span>{" "}
                      <span className="text-muted-foreground">
                        {b.reference} · {b.quantity}{" "}
                        {b.quantity === 1 ? "unit" : "units"}
                      </span>
                      <span className="block text-muted-foreground tabular-nums">
                        Paid {naira(b.paidMinor, cur)} · balance{" "}
                        {naira(b.balanceMinor, cur)}
                      </span>
                    </span>
                    <ToneBadge
                      value={
                        b.eligible
                          ? ["Ready", "ok"]
                          : [BLOCK_TEXT[b.block ?? ""] ?? "Blocked", "warn"]
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                No active bookings on this item.
              </p>
            )}
            {!confirming ? (
              <p className="text-sm text-muted-foreground">
                Payments so far go onto each order. Held and unapproved bookings
                stay as they are.
              </p>
            ) : null}
          </>
        )}
        {error ? (
          <FormFeedback appearance="dashboard">{error}</FormFeedback>
        ) : null}
      </div>
    </SheetFrame>
  )
}
