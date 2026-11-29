"use client"

import {
  StorefrontArtwork,
  StorefrontPrice,
  availabilityLabel,
  formatStorefrontItemPrice,
} from "@ewatrade/storefront-runtime/primitives"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ewatrade/ui"
import type { CSSProperties } from "react"
import type { useCommerceDetail } from "./commerce-detail"
import { TemplateActions } from "./template-actions"

/** The shared item detail dialog: photo, price, option picker and contact actions. */
export function CommerceItemDialog({
  detail,
  domain,
  mode,
  className,
  style,
}: {
  detail: ReturnType<typeof useCommerceDetail>
  domain: string
  mode: string
  /** A template's own dialog styling; the dialog renders outside the page. */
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
                item={selected}
                optionPhotoUrl={currentOption?.photoUrl}
              />
            ) : null}
            <StorefrontPrice item={selected} chatAvailable={!!itemAction} />
            {options.length ? (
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
            {availabilityLabel(
              currentOption?.availability ?? selected.availability,
            ) ? (
              <p>
                {availabilityLabel(
                  currentOption?.availability ?? selected.availability,
                )}
              </p>
            ) : null}
            <div className="tf-dialog-actions">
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
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => void action.run(itemAction)}
                >
                  Ask about{" "}
                  {selected.kind === "SERVICE" ? "this service" : "this piece"}{" "}
                  ↗
                </Button>
              ) : null}
              {!requestAction && !itemAction ? (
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
            {action.notice ? <output>{action.notice}</output> : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
