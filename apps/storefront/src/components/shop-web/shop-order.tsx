"use client"

import {
  type LineCommand,
  type ServerLine,
  type ShopItemView,
  type WebLine,
  applyQuantity,
  applyRemoval,
  applyScan,
  dropLine,
  formatShopMoney,
  fromServerLines,
  itemsLabel,
  newClientId,
  orderTotals,
  reconcileLine,
} from "@/lib/shop-web/core"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { Icon } from "./icons"
import { KeepOrdersPromptRow, KeepOrdersSheet } from "./keep-orders"
import { QrCode } from "./qr-code"
import { Scanner } from "./scanner"
import { ShopCallError, errorText, shopCall } from "./shop-call"
import { Sheet, ShopTop, useShopDevice } from "./shop-chrome"
import type { ShopView } from "./types"

type OrderState = {
  id: string
  number: string
  status: "OPEN" | "SUBMITTED" | "CANCELLED"
  till: { qrValue: string } | null
}
type Doc = { lines: WebLine[]; queue: LineCommand[] }
type Result =
  | { kind: "added"; clientLineId: string }
  | { kind: "notfound"; barcode: string }
  | null

const storageKey = (orderId: string) => `ewatrade.shop.order.${orderId}`

function readDoc(orderId: string): Doc | null {
  try {
    const raw = window.localStorage.getItem(storageKey(orderId))
    const doc = raw ? (JSON.parse(raw) as Doc) : null
    return doc && Array.isArray(doc.lines) && Array.isArray(doc.queue)
      ? doc
      : null
  } catch {
    return null
  }
}
function writeDoc(orderId: string, doc: Doc) {
  try {
    if (doc.queue.length)
      window.localStorage.setItem(storageKey(orderId), JSON.stringify(doc))
    else window.localStorage.removeItem(storageKey(orderId))
  } catch {
    /* Storage full or private mode: the queue still lives in memory. */
  }
}

function useOnline() {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => {
      window.removeEventListener("online", update)
      window.removeEventListener("offline", update)
    }
  }, [])
  return online
}

export function ShopOrder({
  shop,
  order: initialOrder,
  lines: serverLines,
  secured,
  openScanner,
}: {
  shop: ShopView
  order: OrderState
  lines: ServerLine[]
  secured: boolean
  openScanner: boolean
}) {
  const router = useRouter()
  const device = useShopDevice()
  const online = useOnline()
  const [order, setOrder] = useState(initialOrder)
  const docRef = useRef<Doc>({
    lines: fromServerLines(serverLines),
    queue: [],
  })
  const [doc, setDocState] = useState<Doc>(docRef.current)
  const commit = useCallback(
    (next: Doc) => {
      docRef.current = next
      setDocState(next)
      writeDoc(initialOrder.id, next)
    },
    [initialOrder.id],
  )
  const [scanning, setScanning] = useState(
    openScanner && initialOrder.status === "OPEN",
  )
  const [selected, setSelected] = useState<string | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const [result, setResult] = useState<Result>(null)
  const [flash, setFlash] = useState<{
    kind: "added" | "notfound"
    at: number
  } | null>(null)
  const [removed, setRemoved] = useState<{
    clientLineId: string
    name: string
  } | null>(null)
  const [confirmPay, setConfirmPay] = useState(false)
  const [keepSheet, setKeepSheet] = useState(false)
  const [isSecured, setIsSecured] = useState(secured)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const flushing = useRef(false)
  const base = `/s/${shop.token}`
  const money = (minor: number) => formatShopMoney(minor, shop.currencyCode)

  // Scans waiting from an earlier visit (offline) come back first.
  useEffect(() => {
    const stored = readDoc(initialOrder.id)
    if (stored?.queue.length) commit(stored)
  }, [commit, initialOrder.id])

  const flush = useCallback(async () => {
    if (flushing.current) return
    flushing.current = true
    try {
      for (;;) {
        const command = docRef.current.queue[0]
        if (!command) break
        try {
          const { line } = await shopCall<{ line: ServerLine }>(
            "orders.command",
            { orderId: initialOrder.id, command },
          )
          const rest = docRef.current.queue.filter(
            (entry) => entry.commandId !== command.commandId,
          )
          commit({
            queue: rest,
            lines: reconcileLine(docRef.current.lines, line, rest),
          })
        } catch (error) {
          if (error instanceof ShopCallError && error.offline) break
          const code = error instanceof ShopCallError ? error.code : ""
          if (code === "ORDER_NOT_OPEN") {
            commit({ lines: docRef.current.lines, queue: [] })
            router.refresh()
            break
          }
          // Refused for good (unknown item, invalid): drop it, say why.
          const rest = docRef.current.queue.slice(1)
          commit({
            queue: rest,
            lines:
              command.kind === "add"
                ? dropLine(docRef.current.lines, command.clientLineId)
                : docRef.current.lines,
          })
          setNotice(errorText(error))
        }
      }
    } finally {
      flushing.current = false
    }
  }, [commit, initialOrder.id, router])

  useEffect(() => {
    if (!online || !doc.queue.length) return
    void flush()
    const retry = setInterval(() => void flush(), 8000)
    return () => clearInterval(retry)
  }, [online, doc.queue.length, flush])

  const addScan = useCallback(
    (barcode: string, item: ShopItemView | null) => {
      const scan = applyScan(
        docRef.current.lines,
        { barcode, item },
        { commandId: newClientId(), clientLineId: newClientId() },
      )
      commit({
        lines: scan.lines,
        queue: [...docRef.current.queue, scan.command],
      })
      setResult({ kind: "added", clientLineId: scan.clientLineId })
      setFresh(scan.clientLineId)
      setFlash({ kind: "added", at: Date.now() })
      void flush()
    },
    [commit, flush],
  )

  const onDetect = useCallback(
    async (barcode: string) => {
      setNotice(null)
      if (!navigator.onLine) {
        addScan(barcode, null)
        return
      }
      try {
        const found = await shopCall<
          | { status: "found"; item: ShopItemView }
          | { status: "unknown"; barcode: string }
        >("orders.lookup", { businessId: shop.businessId, barcode })
        if (found.status === "found") addScan(barcode, found.item)
        else {
          setResult({ kind: "notfound", barcode })
          setFlash({ kind: "notfound", at: Date.now() })
        }
      } catch (error) {
        // No connection: keep scanning, the item waits for its price.
        if (error instanceof ShopCallError && error.offline)
          addScan(barcode, null)
        else setNotice(errorText(error))
      }
    },
    [addScan, shop.businessId],
  )

  const change = (clientLineId: string, quantity: number) => {
    const next = applyQuantity(
      docRef.current.lines,
      clientLineId,
      quantity,
      newClientId(),
    )
    if (!next) return
    commit({
      lines: next.lines,
      queue: [...docRef.current.queue, next.command],
    })
    void flush()
  }
  const setRemovedState = (clientLineId: string, isRemoved: boolean) => {
    const next = applyRemoval(
      docRef.current.lines,
      clientLineId,
      isRemoved,
      newClientId(),
    )
    if (!next) return
    commit({
      lines: next.lines,
      queue: [...docRef.current.queue, next.command],
    })
    const line = next.lines.find((entry) => entry.clientLineId === clientLineId)
    setRemoved(
      isRemoved && line
        ? { clientLineId, name: line.name ?? `Item ${line.barcode ?? ""}` }
        : null,
    )
    setSelected(null)
    void flush()
  }
  useEffect(() => {
    if (!removed) return
    const timer = setTimeout(() => setRemoved(null), 6000)
    return () => clearTimeout(timer)
  }, [removed])

  const pay = async () => {
    setBusy(true)
    setNotice(null)
    try {
      await flush()
      if (docRef.current.queue.length)
        throw new ShopCallError(
          "OFFLINE",
          "Some items haven’t synced yet. Try again when you’re connected.",
          0,
        )
      const { order: submitted } = await shopCall<{ order: OrderState }>(
        "orders.submit",
        { orderId: initialOrder.id },
      )
      setOrder({ ...order, status: submitted.status, till: submitted.till })
      setConfirmPay(false)
      if (!isSecured) setKeepSheet(true)
    } catch (error) {
      setNotice(errorText(error))
      setConfirmPay(false)
    } finally {
      setBusy(false)
    }
  }
  const unlock = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const { order: reopened } = await shopCall<{ order: OrderState }>(
        "orders.reopen",
        { orderId: initialOrder.id },
      )
      setOrder({ ...order, status: reopened.status, till: null })
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const totals = orderTotals(doc.lines)
  const unpriced =
    totals.missingPriceLineCount + totals.waitingPriceLineCount > 0
  const totalText = `${money(totals.pricedTotalMinor)}${unpriced ? "+" : ""}`
  const active = doc.lines.filter((line) => !line.removed)
  const header = (locked?: boolean) => (
    <ShopTop
      shop={shop}
      backHref={`${base}?tab=instore`}
      title={`Order ${order.number}`}
      sub={shop.name}
      locked={locked}
    />
  )

  const priceLine = (line: WebLine, paidView = false) => {
    if (line.name === null)
      return (
        <small className="muted">
          {online ? "Checking…" : "Price shows when you’re back online"}
        </small>
      )
    if (line.unitPriceMinor === null)
      return <small className="ask">Ask the cashier for the price</small>
    return (
      <small>
        {money(line.unitPriceMinor)}
        {line.quantity > 1 || paidView ? ` × ${line.quantity}` : ""}
      </small>
    )
  }
  const lineAmount = (line: WebLine) =>
    line.name === null || line.unitPriceMinor === null
      ? "—"
      : money(line.unitPriceMinor * line.quantity)
  const lineName = (line: WebLine) =>
    line.name
      ? `${line.name}${line.detail ? ` · ${line.detail}` : ""}`
      : `Item ${line.barcode ?? ""}`

  const lineList = (locked: boolean) => (
    <ul className="rows lines">
      {active.map((line) => {
        const isSelected = !locked && selected === line.clientLineId
        const body = (
          <>
            <span className="rt">
              <b>{lineName(line)}</b>
              {priceLine(line)}
            </span>
            <span className="amt">{lineAmount(line)}</span>
            {line.waiting && !online ? (
              <Icon name="clock" className="wait" />
            ) : null}
          </>
        )
        return (
          <li
            key={line.clientLineId}
            className={`${fresh === line.clientLineId ? "fresh" : ""} ${isSelected ? "sel" : ""}`}
          >
            {locked ? (
              <div className="row">{body}</div>
            ) : (
              <button
                type="button"
                className="row"
                aria-expanded={isSelected}
                onClick={() =>
                  setSelected(isSelected ? null : line.clientLineId)
                }
              >
                {body}
              </button>
            )}
            {isSelected ? (
              <div className="edit">
                <Stepper
                  quantity={line.quantity}
                  onChange={(quantity) => change(line.clientLineId, quantity)}
                />
                <button
                  type="button"
                  className="txtlink danger"
                  onClick={() => setRemovedState(line.clientLineId, true)}
                >
                  Remove
                </button>
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )

  if (order.status === "CANCELLED")
    return (
      <>
        {header()}
        <main className="sw-main">
          <section className="handoff page wrap">
            <h2>This order was cancelled</h2>
            <p>Start a new order to scan items again.</p>
            <Link className="btn pri full" href={`${base}?tab=instore`}>
              Back to the shop
            </Link>
          </section>
        </main>
      </>
    )

  if (order.status === "SUBMITTED" && order.till)
    return (
      <>
        {header(true)}
        <main className="sw-main">
          <section className="qrsec wrap">
            <h2>Show this at the till</h2>
            <div className="qrbox big">
              <QrCode
                value={order.till.qrValue}
                label={`Order ${order.number} code for the cashier`}
              />
            </div>
            <p className="code-sm">{order.number}</p>
            <p className="fine">
              <Icon name="sun" />
              Turn your screen brightness up
            </p>
          </section>
          <div className="wrap sumrow">
            <span>
              {itemsLabel(totals.itemCount)}
              {totals.missingPriceLineCount
                ? ` · ${totals.missingPriceLineCount} price${totals.missingPriceLineCount > 1 ? "s" : ""} at the till`
                : ""}
            </span>
            <b>{totalText}</b>
          </div>
          <details className="wrap more">
            <summary>See items</summary>
            {lineList(true)}
          </details>
          {isSecured ? null : (
            <div className="wrap">
              <KeepOrdersPromptRow onOpen={() => setKeepSheet(true)} />
            </div>
          )}
          {notice ? <p className="err wrap">{notice}</p> : null}
        </main>
        <div className="foot">
          <div className="foot-in">
            <button
              type="button"
              className="btn grow"
              disabled={busy || !online}
              onClick={unlock}
            >
              Unlock to add items
            </button>
          </div>
        </div>
        {keepSheet ? (
          <KeepOrdersSheet
            shop={shop}
            onClose={() => setKeepSheet(false)}
            onSaved={() => setIsSecured(true)}
          />
        ) : null}
      </>
    )

  const resultLine =
    result?.kind === "added"
      ? doc.lines.find((line) => line.clientLineId === result.clientLineId)
      : null
  const payBlocked = !active.length || !online || busy

  return (
    <>
      {header()}
      {!online ? (
        <div className="strip warn" aria-live="polite">
          <div className="wrap">
            <Icon name="wifiOff" />
            <span>
              You’re offline. Keep scanning: items sync when you’re back.
            </span>
          </div>
        </div>
      ) : null}
      <main className="sw-main">
        {active.length ? (
          <div className="wrap sumrow">
            <span>{itemsLabel(totals.itemCount)}</span>
            <b>{totalText}</b>
          </div>
        ) : null}
        {active.length ? (
          lineList(false)
        ) : (
          <p className="quiet wrap">Scanned items show here.</p>
        )}
        {notice ? <p className="err wrap">{notice}</p> : null}
      </main>
      <div className="foot">
        {!online ? (
          <p className="footnote">Pay at the till needs a connection.</p>
        ) : null}
        <div className="foot-in">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setResult(null)
              setScanning(true)
            }}
          >
            <Icon name="scan" />
            Scan
          </button>
          <button
            type="button"
            className="btn pri grow"
            disabled={payBlocked}
            onClick={() => setConfirmPay(true)}
          >
            Pay at the till · {totalText}
          </button>
        </div>
      </div>
      {removed ? (
        <div className="toast" aria-live="polite">
          <span>Removed {removed.name}</span>
          <button
            type="button"
            onClick={() => {
              setRemovedState(removed.clientLineId, false)
              setRemoved(null)
            }}
          >
            Undo
          </button>
        </div>
      ) : null}
      {confirmPay ? (
        <Sheet label="Pay at the till" onClose={() => setConfirmPay(false)}>
          <h3>Pay at the till?</h3>
          <p>
            Your order locks so nothing changes while the cashier checks it.
          </p>
          <p className="sumline">
            {itemsLabel(totals.itemCount)} · <b>{totalText}</b>
            {totals.missingPriceLineCount
              ? ` · ${totals.missingPriceLineCount} price${totals.missingPriceLineCount > 1 ? "s" : ""} at the till`
              : ""}
          </p>
          <div className="stack">
            <button
              type="button"
              className="btn pri full"
              disabled={busy}
              onClick={pay}
            >
              {busy ? "Locking your order…" : "Pay at the till"}
            </button>
            <button
              type="button"
              className="btn full"
              onClick={() => setConfirmPay(false)}
            >
              Keep scanning
            </button>
          </div>
        </Sheet>
      ) : null}
      {scanning && device ? (
        <Scanner
          platform={device.platform}
          flash={flash}
          onDetect={onDetect}
          onClose={() => {
            setScanning(false)
            setResult(null)
          }}
          bottom={
            <>
              {result?.kind === "notfound" ? (
                <div className="res warn">
                  <div className="res-in">
                    <span className="rt">
                      <b>Not in {shop.name}’s list</b>
                      <small>
                        Barcode {result.barcode} · the cashier can price it at
                        the till.
                      </small>
                    </span>
                    <div className="res-actions">
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => addScan(result.barcode, null)}
                      >
                        Add for the cashier
                      </button>
                      <button
                        type="button"
                        className="txtlink"
                        onClick={() => setResult(null)}
                      >
                        Scan next
                      </button>
                    </div>
                  </div>
                </div>
              ) : resultLine ? (
                <div className="res">
                  <div className="res-in">
                    <span className="rt">
                      <small className="ok">
                        <Icon name="check" />
                        Added
                      </small>
                      <b>{lineName(resultLine)}</b>
                      {priceLine(resultLine)}
                    </span>
                    <Stepper
                      quantity={resultLine.quantity}
                      onChange={(quantity) =>
                        change(resultLine.clientLineId, quantity)
                      }
                    />
                  </div>
                </div>
              ) : null}
              {notice ? <p className="err wrap">{notice}</p> : null}
              <div className="wrap">
                <button
                  type="button"
                  className="btn pri full"
                  onClick={() => {
                    setScanning(false)
                    setResult(null)
                  }}
                >
                  {active.length
                    ? `Done · ${itemsLabel(totals.itemCount)} · ${totalText}`
                    : "Done"}
                </button>
              </div>
            </>
          }
        />
      ) : null}
    </>
  )
}

function Stepper({
  quantity,
  onChange,
}: {
  quantity: number
  onChange: (quantity: number) => void
}) {
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label="Fewer"
        disabled={quantity <= 1}
        onClick={() => onChange(quantity - 1)}
      >
        −
      </button>
      <span aria-live="polite">{quantity}</span>
      <button
        type="button"
        aria-label="More"
        onClick={() => onChange(quantity + 1)}
      >
        +
      </button>
    </div>
  )
}
