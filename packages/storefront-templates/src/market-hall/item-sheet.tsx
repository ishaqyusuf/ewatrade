"use client"

import {
  StorefrontArtwork,
  availabilityLabel,
  formatStorefrontItemPrice,
} from "@ewatrade/storefront-runtime/primitives"
import { useStorefrontContext } from "@ewatrade/storefront-runtime/react"
import {
  Button,
  FieldLegend,
  FieldSet,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  ToggleGroup,
  ToggleGroupItem,
} from "@ewatrade/ui"
import { TemplateActions, type useCommerceDetail } from "../shared/commerce"
import { useChatAvailable } from "./detail-context"

/** The item detail Sheet: price, options, specs and the request/enquiry actions. */
export function ItemSheet({
  detail,
  domain,
}: {
  detail: ReturnType<typeof useCommerceDetail>
  domain: string
}) {
  const { mode } = useStorefrontContext()
  const chat = useChatAvailable()
  const {
    selected,
    options,
    currentOption,
    setOptionId,
    close,
    requestAction,
    itemAction,
    action,
  } = detail
  const enquiryAction =
    itemAction ??
    (action.allowed({ type: "openConversation" })
      ? { type: "openConversation" as const }
      : null)
  const priced = currentOption ?? selected
  const price = !priced
    ? ""
    : priced.priceMinor === null
      ? selected && chat(selected)
        ? "Ask for price"
        : "Price not listed"
      : formatStorefrontItemPrice(
          priced.priceMinor,
          priced.currencyCode,
          !currentOption && !!selected?.isFromPrice,
        )
  const status = availabilityLabel(
    currentOption?.availability ?? selected?.availability,
  )
  return (
    <Sheet
      open={!!selected}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <SheetContent side="right" className="mh-sheet">
        {selected ? (
          <>
            <SheetHeader className="mh-sheet-head">
              <SheetTitle className="mh-sheet-title">
                {selected.name}
              </SheetTitle>
              <SheetDescription className="mh-sheet-summary">
                {selected.description ??
                  "View the listed price and available options."}
              </SheetDescription>
            </SheetHeader>
            <div className="mh-sheet-scroll">
              <div className="mh-sheet-art">
                <StorefrontArtwork
                  slot="detail"
                  item={selected}
                  optionPhotoUrl={currentOption?.photoUrl}
                />
              </div>
              <p className="mh-sheet-price">
                <span className="mh-price">{price}</span>
                {currentOption && options.length === 1 ? (
                  <span>{currentOption.name}</span>
                ) : null}
              </p>
              {options.length > 1 ? (
                <FieldSet className="mh-options">
                  <FieldLegend variant="label">Option</FieldLegend>
                  <ToggleGroup
                    className="mh-options-group"
                    variant="outline"
                    orientation="vertical"
                    aria-label={`${selected.name} options`}
                    value={currentOption ? [currentOption.id] : []}
                    onValueChange={(next) => {
                      // Single choice: re-pressing the active option yields an empty array.
                      if (next[0]) setOptionId(next[0])
                    }}
                  >
                    {options.map((option) => (
                      <ToggleGroupItem key={option.id} value={option.id}>
                        <span>{option.name}</span>
                        <span className="mh-price">
                          {option.availability === "OUT_OF_STOCK"
                            ? "Out of stock"
                            : option.priceMinor === null
                              ? "Price not listed"
                              : formatStorefrontItemPrice(
                                  option.priceMinor,
                                  option.currencyCode,
                                )}
                        </span>
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </FieldSet>
              ) : null}
              {selected.category || status ? (
                <dl className="mh-specs">
                  {selected.category ? (
                    <div>
                      <dt>Category</dt>
                      <dd>{selected.category.name}</dd>
                    </div>
                  ) : null}
                  {status ? (
                    <div>
                      <dt>Availability</dt>
                      <dd>{status}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {selected.kind === "SERVICE" ? (
                <p className="mh-help">
                  Continuing does not book a time or place an order.
                </p>
              ) : null}
              {!requestAction && !enquiryAction ? (
                <p className="mh-help">
                  Customer requests and messaging are unavailable for this
                  offering.
                </p>
              ) : null}
              {mode === "preview" ? (
                <p className="mh-help">Private preview. Nothing is sent.</p>
              ) : null}
              <TemplateActions
                key={selected.id}
                domain={domain}
                item={selected}
                selectedOptions={detail.selectedOptions}
              />
              {action.notice ? (
                <output className="mh-help">{action.notice}</output>
              ) : null}
            </div>
            <SheetFooter className="mh-sheet-actions">
              <SheetClose render={<Button variant="outline" />}>
                Close
              </SheetClose>
              {enquiryAction ? (
                <Button
                  variant={requestAction ? "outline" : "default"}
                  disabled={action.busy}
                  onClick={() => void action.run(enquiryAction)}
                >
                  {enquiryAction.type === "openConversation"
                    ? "Message business"
                    : selected.kind === "SERVICE"
                      ? "Ask about this service"
                      : "Ask about this item"}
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
                  Continue to request
                </Button>
              ) : null}
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
