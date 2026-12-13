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
  DateControl,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  SelectControl,
} from "@ewatrade/ui"
import { type CSSProperties, type ReactNode, useId, useState } from "react"
import type { useCommerceDetail } from "./commerce-detail"
import { quickAddOption, useQuickAddToBag, useRequestAhead } from "./quick-add"
import { TemplateActions } from "./template-actions"

function ExpandableArtwork({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="tf-artwork" data-expanded={expanded}>
      {children}
      <Button
        variant="ghost"
        size="icon"
        type="button"
        aria-label={expanded ? "Reduce image" : "Expand image"}
        onClick={() => setExpanded(!expanded)}
      >
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </Button>
    </div>
  )
}

/** The shared item detail dialog: photo, price, option picker and contact actions. */
export function CommerceItemDialog({
  detail,
  domain,
  mode,
  quantityPicker,
  expandArtwork,
  singleEnquiry,
  className,
  style,
}: {
  detail: ReturnType<typeof useCommerceDetail>
  domain: string
  mode: string
  /** A template's own dialog styling; the dialog renders outside the page. */
  quantityPicker?: boolean
  expandArtwork?: boolean
  singleEnquiry?: boolean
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
  const optionId = useId()
  const dateId = useId()
  const [bagNotice, setBagNotice] = useState({ itemId: "", message: "" })
  const artwork =
    selected &&
    (selected.kind === "PRODUCT" ||
      currentOption?.photoUrl ||
      selected.photoUrl) ? (
      <StorefrontArtwork
        slot="detail"
        item={selected}
        optionPhotoUrl={currentOption?.photoUrl}
      />
    ) : null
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
            {expandArtwork && artwork ? (
              <ExpandableArtwork key={selected.id}>{artwork}</ExpandableArtwork>
            ) : (
              artwork
            )}
            {preordering ? (
              <PreorderDialogPanel
                key={`preorder-${selected.id}`}
                preorder={preorder}
              />
            ) : (
              <StorefrontPrice item={selected} chatAvailable={!!itemAction} />
            )}
            {!preordering && options.length ? (
              <Field>
                <FieldLabel htmlFor={optionId}>Option</FieldLabel>
                <SelectControl
                  id={optionId}
                  aria-label="Option"
                  value={currentOption?.id ?? ""}
                  onValueChange={setOptionId}
                  options={options.map((option) => ({
                    value: option.id,
                    label: `${option.name} · ${
                      option.availability === "OUT_OF_STOCK"
                        ? "Out of stock"
                        : option.priceMinor === null
                          ? "Price not listed"
                          : formatStorefrontItemPrice(
                              option.priceMinor,
                              option.currencyCode,
                            )
                    }`,
                  }))}
                />
              </Field>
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
              <Field>
                <FieldLabel htmlFor={dateId}>Preferred date</FieldLabel>
                <DateControl
                  id={dateId}
                  type="date"
                  min={ahead.earliest}
                  value={aheadDate}
                  onValueChange={setAheadDate}
                />
                <FieldDescription className="tf-help">
                  A preference, not a reservation. {business.name} confirms
                  stock and the date before you pay.
                </FieldDescription>
              </Field>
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
              selectedOptions={
                singleEnquiry && itemAction ? null : selectedOptions
              }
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
