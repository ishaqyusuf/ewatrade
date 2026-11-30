import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { minorToStatedAmount } from "@ewatrade/assistant/general/stated-money"
import { Children, Fragment, type ReactNode, isValidElement } from "react"
import { RowDivider, StatusPill, type StatusPillTone } from "../green-till/kit"
import { stockCustodyText } from "./general-stock-editor-parts"
import {
  NOT_RECORDED,
  onHandChange,
  operationHeadline,
  readableWhen,
  recordStatusPill,
  sentenceWords,
  signedQuantity,
  varianceHeadline,
} from "./native-stock-record-summary"

type Inventory = RouterOutputs["inventory"]
export type NativeStockOperation = NonNullable<Inventory["operationAudit"]>
export type NativeStockCount = Inventory["stockCountReview"]
export type NativeStockCloseout = Inventory["closeoutReview"]
export type NativeStockTransfer = Inventory["transferReview"]

const named = (product: string, variant: string) =>
  variant ? `${product} · ${variant}` : product
function cost(minor: number | string | null, currency: string | null) {
  if (minor === null) return null
  try {
    return `${currency ?? ""} ${minorToStatedAmount(minor)}`.trim()
  } catch {
    return null
  }
}

const operationTitles: Partial<Record<NativeStockOperation["type"], string>> = {
  RECEIPT: "Stock received",
  ADJUSTMENT: "Stock adjusted",
  INTERNAL_USE: "Stock used",
  CORRECTION: "Stock correction",
  CORRECTION_REPLACEMENT: "Stock correction",
  CORRECTION_REVERSAL: "Correction reversal",
  COUNT_RECONCILIATION: "Count reconciliation",
  CUSTODY_ASSIGNMENT: "Stock assigned",
  CUSTODY_RETURN: "Stock returned",
  TRANSFORMATION: "Stock repacked",
  STOCK_TRANSITION: "Stock transfer movement",
}

type Refresh = { onRefresh?: () => void }

export function StockOperationContent({
  op,
  onRefresh,
}: { op: NativeStockOperation } & Refresh) {
  const corrected = op.correctionIds.length > 0
  return (
    <>
      <SummaryCard
        headline={operationHeadline(op.movements)}
        icon="Package"
        onRefresh={onRefresh}
        pill={
          corrected
            ? { label: "Corrected later", tone: "warn" }
            : { label: "Recorded", tone: "ok" }
        }
        sub={`${op.movements.length} ${op.movements.length === 1 ? "item" : "items"}${op.movements[0] ? ` · ${op.movements[0].storeName}` : ""}`}
        title={operationTitles[op.type] ?? sentenceWords(op.type)}
        when={readableWhen(op.effectiveAt)}
      />
      {op.correctionOfOperationId ? (
        <Note>
          This corrects an earlier record. The earlier record stays in history.
        </Note>
      ) : null}
      {op.transformationConserved === false ? (
        <Note>This repack did not conserve the stock exactly.</Note>
      ) : null}
      <Caption>Items</Caption>
      <Rows>
        {op.movements.map((row) => {
          const change = onHandChange(
            row.previousOnHandQuantity,
            row.resultingOnHandQuantity,
          )
          const unitCost = cost(
            row.unitCostMinorSnapshot,
            row.currencyCodeSnapshot,
          )
          return (
            <ItemRow
              key={row.id}
              direction={change.direction}
              meta={[
                row.enteredInventoryUnitName,
                unitCost ? `cost ${unitCost} each` : null,
                stockCustodyText(row.custodyType),
                row.reversalOfMovementId
                  ? "reverses an earlier movement"
                  : row.reversalIds.length
                    ? "reversed later"
                    : null,
              ]}
              name={named(row.productName, row.variantName)}
              sub={change.text}
              value={signedQuantity(
                change.direction === "down"
                  ? `-${row.enteredQuantity}`
                  : row.enteredQuantity,
              )}
            />
          )
        })}
      </Rows>
      <Caption>Details</Caption>
      <Rows>
        <Detail label="Reason" value={op.reason ?? NOT_RECORDED} />
        <Detail label="Source" value={op.source || NOT_RECORDED} />
        {op.categories.length ? (
          <Detail
            label="Categories"
            value={op.categories.map((row) => row.name).join(", ")}
          />
        ) : null}
        <Detail label="Recorded" value={readableWhen(op.createdAt)} />
        {corrected ? (
          <Detail
            label="Corrected"
            value={`${op.correctionIds.length} ${op.correctionIds.length === 1 ? "time" : "times"} later`}
          />
        ) : null}
      </Rows>
      <Footnote>
        A cost is not a purchase or payment. Opening this record changes no
        stock.
      </Footnote>
    </>
  )
}

export function StockCountContent({
  count,
  onRefresh,
}: { count: NativeStockCount } & Refresh) {
  const status = recordStatusPill(count.status)
  return (
    <>
      <SummaryCard
        headline={varianceHeadline(
          count.lines.map((line) => line.varianceQuantity),
        )}
        icon="ClipboardList"
        onRefresh={onRefresh}
        pill={status}
        sub={`${count.lines.length} ${count.lines.length === 1 ? "item" : "items"} counted`}
        title="Stock count"
        when={readableWhen(count.finalizedAt ?? count.createdAt)}
      />
      <Note>
        {count.status === "DRAFT"
          ? count.canFinalize
            ? "Counts are saved and can still be finalized."
            : "Stock or units changed since this count was saved, so it can't be finalized. Start a fresh count."
          : count.status === "FINALIZED"
            ? "Finalized. This record no longer changes."
            : "Cancelled. This record no longer changes."}
      </Note>
      <Caption>Items</Caption>
      <Rows>
        {count.lines.map((line) => {
          const variance = Number(line.varianceQuantity)
          return (
            <ItemRow
              key={line.id}
              direction={variance > 0 ? "up" : variance < 0 ? "down" : "none"}
              meta={[
                `System ${line.expectedQuantity} · counted ${line.observedQuantity} ${line.unitName}`,
                stockCustodyText(line.custodyType),
                !line.stockCurrent || !line.configurationCurrent
                  ? "changed since saved"
                  : null,
              ]}
              name={named(line.productName, line.variantName)}
              sub={
                variance === 0
                  ? "Matches"
                  : `Now ${line.currentQuantity} on hand`
              }
              value={signedQuantity(line.varianceQuantity)}
            />
          )
        })}
      </Rows>
      <Caption>Details</Caption>
      <Rows>
        <Detail label="Reason" value={count.reason ?? NOT_RECORDED} />
        <Detail label="Saved" value={readableWhen(count.createdAt)} />
        {count.finalizedAt ? (
          <Detail label="Finalized" value={readableWhen(count.finalizedAt)} />
        ) : null}
      </Rows>
      <Footnote>Opening this record changes no stock.</Footnote>
    </>
  )
}

export function StockCloseoutContent({
  closeout,
  onRefresh,
}: { closeout: NativeStockCloseout } & Refresh) {
  return (
    <>
      <SummaryCard
        headline={varianceHeadline(
          closeout.lines.map((line) => line.varianceQuantity),
        )}
        icon="ClipboardList"
        onRefresh={onRefresh}
        pill={recordStatusPill(closeout.status)}
        sub={stockCustodyText(closeout.custodyType)}
        title="Custody closeout"
        when={readableWhen(closeout.finalizedAt ?? closeout.createdAt)}
      />
      <Note>
        {closeout.status === "DRAFT"
          ? closeout.canFinalize
            ? "Declarations are saved and can still be finalized."
            : "This closeout can't be finalized now. Save a fresh closeout."
          : closeout.status === "FINALIZED"
            ? "Finalized. This record no longer changes."
            : "Cancelled. This record no longer changes."}
      </Note>
      <Caption>Items</Caption>
      <Rows>
        {closeout.lines.map((line) => {
          const variance = Number(line.varianceQuantity)
          return (
            <ItemRow
              key={line.id}
              direction={variance > 0 ? "up" : variance < 0 ? "down" : "none"}
              meta={[
                `Expected ${line.expectedQuantity} · declared ${line.declaredQuantity} ${line.unitName}`,
                !line.preservesReservations ? "below reserved stock" : null,
                !line.stockCurrent ? "stock changed since saved" : null,
              ]}
              name={named(line.productName, line.variantName)}
              sub={
                variance === 0
                  ? "Matches"
                  : `Now ${line.currentQuantity} on hand`
              }
              value={signedQuantity(line.varianceQuantity)}
            />
          )
        })}
      </Rows>
      <Caption>Details</Caption>
      <Rows>
        <Detail label="Reason" value={closeout.reason ?? NOT_RECORDED} />
        <Detail label="Saved" value={readableWhen(closeout.createdAt)} />
        {closeout.finalizedAt ? (
          <Detail
            label="Finalized"
            value={readableWhen(closeout.finalizedAt)}
          />
        ) : null}
      </Rows>
      <Footnote>
        A stock custody closeout, not a financial period close. Opening this
        record changes no stock.
      </Footnote>
    </>
  )
}

export function StockTransferContent({
  transfer,
  storeId,
  onRefresh,
}: { transfer: NativeStockTransfer; storeId: string } & Refresh) {
  const side =
    transfer.sourceStore.id === storeId
      ? `${transfer.sourceStore.name} (source)`
      : `${transfer.targetStore.name} (destination)`
  const unit = transfer.unitName
  return (
    <>
      <SummaryCard
        headline={
          transfer.transit
            ? `${transfer.transit.quantity} of ${transfer.dispatchedQuantity} ${unit}`
            : `${transfer.dispatchedQuantity} ${unit}`
        }
        icon="Truck"
        onRefresh={onRefresh}
        pill={recordStatusPill(transfer.status)}
        sub={`${transfer.transit ? "still on the way · " : ""}${transfer.sourceStore.name} → ${transfer.targetStore.name}`}
        title="Stock transfer"
        when={readableWhen(transfer.createdAt)}
      />
      <Note>
        {transfer.status === "IN_TRANSIT" && transfer.transit
          ? `${transfer.targetStore.name} records receipt; ${transfer.sourceStore.name} can cancel what's still in transit.`
          : "Nothing is left to receive or cancel."}
      </Note>
      <Caption>Receipts so far</Caption>
      {transfer.acknowledgments.length ? (
        <Rows>
          {transfer.acknowledgments.map((row) => (
            <ItemRow
              key={row.id}
              direction="none"
              meta={[readableWhen(row.effectiveAt), row.reason]}
              name={
                row.kind === "RECEIVE"
                  ? `Received at ${transfer.targetStore.name}`
                  : `Returned to ${transfer.sourceStore.name}`
              }
              sub={`${row.remainingAfter} left`}
              value={`${row.quantity} ${unit}`}
            />
          ))}
        </Rows>
      ) : (
        <Footnote>No receipt or cancellation yet.</Footnote>
      )}
      {transfer.acknowledgmentHistoryLimited ? (
        <Footnote>Only the most recent 100 entries are shown.</Footnote>
      ) : null}
      <Caption>Details</Caption>
      <Rows>
        <Detail
          label="Item"
          value={named(transfer.productName, transfer.variantName)}
        />
        <Detail
          label="Dispatched"
          value={`${transfer.dispatchedQuantity} ${unit}, ${readableWhen(transfer.createdAt)}`}
        />
        <Detail label="Unit" value={`${unit} · ×${transfer.factor}`} />
        <Detail label="Opened from" value={side} />
      </Rows>
      <Footnote>Opening this record changes no stock.</Footnote>
    </>
  )
}

function SummaryCard({
  headline,
  icon,
  onRefresh,
  pill,
  sub,
  title,
  when,
}: {
  headline: string
  icon: IconKeys
  onRefresh?: () => void
  pill: { label: string; tone: StatusPillTone }
  sub: string
  title: string
  when: string
}) {
  return (
    <View className="gap-3 rounded-[22px] bg-card p-4 shadow-sm">
      <View className="flex-row items-center gap-3">
        <View className="size-[40px] items-center justify-center rounded-[13px] bg-accent">
          <Icon className="size-[20px] text-accent-foreground" name={icon} />
        </View>
        <View className="min-w-0 flex-1">
          <Text
            accessibilityRole="header"
            className="text-base font-bold [-rn-line-height:22] text-foreground"
          >
            {title}
          </Text>
          <Text className="text-xs [-rn-line-height:18] text-muted-foreground">
            {when}
          </Text>
        </View>
        {onRefresh ? (
          <Pressable
            accessibilityLabel="Refresh record"
            accessibilityRole="button"
            className="size-11 items-center justify-center rounded-full bg-muted"
            haptic
            onPress={onRefresh}
          >
            <Icon className="size-[18px] text-foreground" name="RefreshCw" />
          </Pressable>
        ) : null}
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        <StatusPill label={pill.label} tone={pill.tone} />
      </View>
      <View className="gap-0.5">
        <Text className="text-3xl font-extrabold [-rn-line-height:38] text-foreground">
          {headline}
        </Text>
        <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
          {sub}
        </Text>
      </View>
    </View>
  )
}

function Rows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement)
  if (!rows.length) return null
  return (
    <View className="rounded-[20px] bg-card shadow-sm">
      <View className="overflow-hidden rounded-[20px]">
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            <View>
              {index > 0 ? <RowDivider position="top" /> : null}
              {row}
            </View>
          </Fragment>
        ))}
      </View>
    </View>
  )
}

function ItemRow({
  direction,
  meta,
  name,
  sub,
  value,
}: {
  direction: "up" | "down" | "none"
  meta: Array<string | null>
  name: string
  sub: string
  value: string
}) {
  const largeText = useLargeTextLayout()
  return (
    <View
      className={cn(
        "min-h-[56px] px-3.5 py-3",
        largeText ? "gap-1" : "flex-row items-center gap-3",
      )}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-[15px] font-bold [-rn-line-height:21] text-foreground">
          {name}
        </Text>
        <Text className="text-xs [-rn-line-height:18] text-muted-foreground">
          {meta.filter(Boolean).join(" · ")}
        </Text>
      </View>
      <View className={largeText ? "gap-0.5" : "items-end gap-0.5"}>
        <Text
          className={cn(
            "text-base font-extrabold [-rn-line-height:22]",
            direction === "up"
              ? "text-primary"
              : direction === "down"
                ? "text-destructive"
                : "text-foreground",
          )}
        >
          {value}
        </Text>
        <Text className="text-xs [-rn-line-height:18] text-muted-foreground">
          {sub}
        </Text>
      </View>
    </View>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  const largeText = useLargeTextLayout()
  return (
    <View
      className={cn(
        "min-h-12 px-3.5 py-3",
        largeText ? "gap-0.5" : "flex-row items-center gap-3",
      )}
    >
      <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
        {label}
      </Text>
      <Text
        className={cn(
          "text-sm font-semibold [-rn-line-height:20] text-foreground",
          !largeText && "min-w-0 flex-1 text-right",
        )}
      >
        {value}
      </Text>
    </View>
  )
}

function Caption({ children }: { children: string }) {
  return (
    <Text className="px-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
      {children}
    </Text>
  )
}
function Note({ children }: { children: ReactNode }) {
  return (
    <Text className="px-1 text-sm [-rn-line-height:20] text-foreground">
      {children}
    </Text>
  )
}
function Footnote({ children }: { children: ReactNode }) {
  return (
    <Text className="px-1 text-xs [-rn-line-height:18] text-muted-foreground">
      {children}
    </Text>
  )
}
