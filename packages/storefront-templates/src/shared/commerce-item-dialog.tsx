"use client"

import {
  formatMoney,
  lineTotalMinor,
  quantityProblem,
} from "@ewatrade/storefront-runtime/commerce/model"
import {
  PreorderDialogPanel,
  useProductPreorder,
} from "@ewatrade/storefront-runtime/features/preorder"
import { QuantityStepper } from "@ewatrade/storefront-runtime/features/product"
import {
  StorefrontArtwork,
  StorefrontPrice,
  availabilityLabel,
  formatStorefrontItemPrice,
} from "@ewatrade/storefront-runtime/primitives"
import { useStorefrontContext } from "@ewatrade/storefront-runtime/react"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ewatrade/ui"
import { type CSSProperties, useId, useState } from "react"
import type { useCommerceDetail } from "./commerce-detail"
import { quickAddOption, useQuickAddToBag, useRequestAhead } from "./quick-add"
import { TemplateActions } from "./template-actions"

/** The shared item detail dialog: photo, price, option picker and contact actions. */
export function CommerceItemDialog({
  detail,
  domain,
  mode,
  quantityPicker,
  className,
  style,
}: {
  detail: ReturnType<typeof useCommerceDetail>
  domain: string
  mode: string
  /** A template's own dialog styling; the dialog renders outside the page. */
  quantityPicker?: boolean
  className?: string
  style?: CSSProperties
}) {
  const {
    selected,
    options,
    currentOption,
    selectedOptions,
    setOptionId,
    close,
    requestAction,
    itemAction,
    action,
  } = detail
  const quickAdd = useQuickAddToBag(selected, currentOption?.id)
  const { business } = useStorefrontContext()
  const requestAhead = useRequestAhead(
    selected,
    currentOption?.id,
    business.timezone ?? undefined,
  )
  // Preorder items book through their own panel, never the bag.
  const preorder = useProductPreorder(selected?.id ?? "")
  const preordering = preorder.items.length > 0
  const settled = preorder.loaded && !preordering
  const addToBag = settled ? quickAdd : undefined
  const option =
    quantityPicker && selected && addToBag
      ? quickAddOption(selected, currentOption?.id)
      : null
  const ahead = settled ? requestAhead : undefined
  const [aheadDate, setAheadDate] = useState("")
  const dateId = useId()
  const [bagNotice, setBagNotice] = useState({ itemId: "", message: "" })
  return (
    <Dialog
      open={!!selected}
      onOpenChange={(value) => {
        if (!value) close()
      }}
    >
      <DialogContent
        className={`sf-dialog tf-detail${className ? ` ${className}` : ""}`}
        style={style}
        aria-describedby={
          selected?.description ? "tf-item-description" : undefined
        }
      >
        {selected ? (
          <>
            <DialogTitle>{selected.name}</DialogTitle>
            {selected.description ? (
              <DialogDescription id="tf-item-description">
                {selected.description}
              </DialogDescription>
            ) : null}
            {selected.kind === "PRODUCT" ||
            currentOption?.photoUrl ||
            selected.photoUrl ? (
              <StorefrontArtwork
                slot="detail"
                item={selected}
                optionPhotoUrl={currentOption?.photoUrl}
              />
            ) : null}
            {preordering ? (
              <PreorderDialogPanel
                key={`preorder-${selected.id}`}
                preorder={preorder}
              />
            ) : (
              <StorefrontPrice item={selected} chatAvailable={!!itemAction} />
            )}
            {!preordering && options.length ? (
              <label>
                Option
                <select
                  value={currentOption?.id ?? ""}
                  onChange={(event) => setOptionId(event.target.value)}
                >
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} ·{" "}
                      {option.availability === "OUT_OF_STOCK"
                        ? "Out of stock"
                        : option.priceMinor === null
                          ? "Price not listed"
                          : formatStorefrontItemPrice(
                              option.priceMinor,
                              option.currencyCode,
                            )}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {!preordering &&
            availabilityLabel(
              currentOption?.availability ?? selected.availability,
            ) ? (
              <p>
                {availabilityLabel(
                  currentOption?.availability ?? selected.availability,
                )}
              </p>
            ) : null}
            {ahead ? (
              <label htmlFor={dateId}>
                Preferred date
                <input
                  id={dateId}
                  type="date"
                  min={ahead.earliest}
                  value={aheadDate}
                  onChange={(event) => setAheadDate(event.target.value)}
                />
                <span className="tf-help">
                  A preference, not a reservation. {business.name} confirms
                  stock and the date before you pay.
                </span>
              </label>
            ) : null}
            <div className="tf-dialog-actions">
              {ahead ? (
                <Button
                  onClick={() => {
                    const failure = ahead.add(aheadDate)
                    if (failure)
                      setBagNotice({ itemId: selected.id, message: failure })
                    else close()
                  }}
                >
                  Request ahead
                </Button>
              ) : null}
              {addToBag && option ? (
                <QuantityAdd
                  key={option.id}
                  option={option}
                  onAdd={(quantity) => {
                    const failure = addToBag(quantity, false)
                    if (failure)
                      setBagNotice({ itemId: selected.id, message: failure })
                    else close()
                  }}
                />
              ) : addToBag ? (
                <Button
                  onClick={() => {
                    const failure = addToBag()
                    if (failure)
                      setBagNotice({ itemId: selected.id, message: failure })
                    else close()
                  }}
                >
                  Add to bag
                </Button>
              ) : null}
              {requestAction ? (
                <Button
                  disabled={
                    action.busy ||
                    currentOption?.availability === "OUT_OF_STOCK"
                  }
                  onClick={() => void action.run(requestAction)}
                >
                  Continue to request ↗
                </Button>
              ) : null}
              {itemAction ? (
                <Button
                  variant={addToBag ? "ghost" : "outline"}
                  disabled={action.busy}
                  onClick={() => void action.run(itemAction)}
                >
                  Ask about{" "}
                  {selected.kind === "SERVICE" ? "this service" : "this piece"}{" "}
                  ↗
                </Button>
              ) : null}
              {settled &&
              !addToBag &&
              !ahead &&
              !requestAction &&
              !itemAction &&
              // "Out of stock" above already says why; this line is for the rest.
              !availabilityLabel(
                currentOption?.availability ?? selected.availability,
              ) ? (
                <p>
                  Customer requests and messaging are unavailable for this
                  offering.
                </p>
              ) : null}
            </div>
            {selected.kind === "SERVICE" ? (
              <p className="tf-help">
                The existing request or conversation page collects your details.
                No booking or order is created here.
              </p>
            ) : null}
            {mode === "preview" ? (
              <p className="tf-help">Private preview. Nothing is sent.</p>
            ) : null}
            <TemplateActions
              key={selected.id}
              domain={domain}
              item={selected}
              selectedOptions={selectedOptions}
            />
            {bagNotice.itemId === selected.id && bagNotice.message ? (
              <output>{bagNotice.message}</output>
            ) : null}
            {action.notice ? <output>{action.notice}</output> : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function QuantityAdd({
  option,
  onAdd,
}: {
  option: NonNullable<ReturnType<typeof quickAddOption>>
  onAdd: (quantity: string) => void
}) {
  const id = useId()
  const [quantity, setQuantity] = useState("1")
  const scale = option.unit?.scale ?? 0
  const problem = quantityProblem(quantity, scale)
  const total = lineTotalMinor(option.priceMinor, quantity)
  return (
    <>
      <QuantityStepper
        id={id}
        value={quantity}
        scale={scale}
        label="Quantity"
        onChange={setQuantity}
        invalid={!!problem}
        describedBy={problem ? `${id}-error` : undefined}
      />
      {problem && <output id={`${id}-error`}>{problem}</output>}
      <Button
        disabled={!!problem || total === null}
        onClick={() => onAdd(quantity)}
      >
        Add to bag
        {!problem && total !== null
          ? ` · ${formatMoney(total, option.currencyCode)}`
          : ""}
      </Button>
    </>
  )
}
