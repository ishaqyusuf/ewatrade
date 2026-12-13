"use client"

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ewatrade/ui"
import { TemplateActions, enquirySelection } from "../shared/commerce"
import { ServiceOptionPicker } from "../shared/service-option-picker"
import { NO_BOOKING_LINE, itemPriceLabel } from "./price"
import { SelectionSummary } from "./selection-summary"
import type { ConciergeCollection } from "./use-concierge"
import { ConciergeArtwork, waveformPalette } from "./waveform"

/** Item details for services and products: options, listed prices and the request/message actions. */
export function DetailDialog({
  state,
  domain,
}: {
  state: ConciergeCollection
  domain: string
}) {
  const {
    mode,
    theme,
    action,
    detail,
    setDetailId,
    detailIds,
    detailRequest,
    choose,
    rawSelectedFor,
    requestable,
    setServiceId,
    noticeFor,
    setNoticeFor,
    noticeKey,
  } = state
  return (
    <Dialog
      open={!!detail}
      onOpenChange={(open) => {
        if (!open) setDetailId("")
      }}
    >
      <DialogContent
        className="sc-dialog"
        style={{
          ...waveformPalette(theme),
          fontFamily:
            theme.font === "serif"
              ? 'Georgia, "Times New Roman", serif'
              : '"Geist", system-ui, sans-serif',
        }}
      >
        <div className="sc-dialog-inner">
          <DialogHeader className="sc-detail-head">
            <DialogTitle className="sc-detail-title">
              {detail?.name ?? "Item details"}
            </DialogTitle>
            <DialogDescription>
              {detail?.category?.name ??
                (detail?.kind === "SERVICE" ? "Service" : "Product")}
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="sc-detail">
              <ConciergeArtwork
                index={
                  detail.kind === "SERVICE"
                    ? state.services.indexOf(detail)
                    : state.products.indexOf(detail) + 4
                }
                slot="detail"
                item={detail}
                optionPhotoUrl={
                  detailIds.length === 1
                    ? detail.options.find(
                        (option) => option.id === detailIds[0],
                      )?.photoUrl
                    : undefined
                }
              />
              <p className="sc-detail-price">{itemPriceLabel(detail)}</p>
              {detail.description ? (
                <p className="sc-detail-copy">{detail.description}</p>
              ) : null}
              {detail.kind === "SERVICE" && detail.options.length ? (
                <>
                  <ServiceOptionPicker
                    options={detail.options}
                    value={detailIds}
                    onChange={(next) => choose(detail, next)}
                    disabled={action.busy}
                  />
                  <SelectionSummary
                    service={detail}
                    ids={detailIds}
                    blocked={
                      requestable(detail) &&
                      !!detailIds.length &&
                      !detailRequest
                    }
                  />
                </>
              ) : null}
              {detail.kind === "SERVICE" && requestable(detail) ? (
                <p className="tf-help">{NO_BOOKING_LINE}</p>
              ) : null}
              <TemplateActions
                key={detail.id}
                domain={domain}
                item={detail}
                selectedOptions={
                  enquirySelection(
                    detail,
                    detail.options,
                    detail.kind === "SERVICE" ? rawSelectedFor(detail) : [],
                  ).selectedOptions
                }
              />
              {mode === "preview" ? (
                <p className="tf-help">Private preview. Nothing is sent.</p>
              ) : null}
              {action.notice && noticeFor === noticeKey(detail) ? (
                <output className="sc-notice">{action.notice}</output>
              ) : null}
            </div>
          ) : null}
          <DialogFooter className="sc-detail-actions">
            <DialogClose render={<Button variant="outline" />}>
              Close
            </DialogClose>
            {detail?.kind === "SERVICE" && requestable(detail) ? (
              <Button
                disabled={action.busy || !detailRequest}
                onClick={() => {
                  if (!detailRequest) return
                  setServiceId(detail.id)
                  setNoticeFor(noticeKey(detail))
                  void action.run(detailRequest)
                }}
              >
                Request a quote
              </Button>
            ) : action.allowed({ type: "openConversation" }) ? (
              <Button
                disabled={action.busy}
                onClick={() => {
                  if (detail) setNoticeFor(noticeKey(detail))
                  void action.run({ type: "openConversation" })
                }}
              >
                Message business
              </Button>
            ) : null}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
