"use client"

import { useStorefrontEvents } from "@ewatrade/events/storefront-client"
import {
  productWhatsAppUrl,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import {
  useStorefrontContact,
  useStorefrontContext,
} from "@ewatrade/storefront-runtime/react"
import { shareStorefrontLink } from "@ewatrade/storefront-runtime/share"
import { Button } from "@ewatrade/ui"
import { useState } from "react"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { useNavigation } from "./template-host"

/**
 * Share and WhatsApp enquiry behaviour behind every template's actions: the
 * enquiry link exists only on live pages with a valid public number, and Share
 * never shares from a preview.
 */
export function useTemplateActions({
  domain,
  item,
  selectedOptions,
}: {
  domain: string
  item?: PublicCatalogItem
  selectedOptions?: readonly { name: string }[] | null
}) {
  const { mode, business } = useStorefrontContext()
  const events = useStorefrontEvents()
  const action = useNavigation()
  const contact = useStorefrontContact()
  const enquiryHref =
    mode === "live" && selectedOptions !== null
      ? productWhatsAppUrl(
          contact.whatsAppPhone,
          item?.name ?? "your products and services",
          item
            ? `https://${domain}${storefrontItemHref(item.id)}`
            : `https://${domain}/`,
          item ? selectedOptions : undefined,
        )
      : null
  const [sharing, setSharing] = useState(false)
  const [notice, setNotice] = useState("")
  const [manualLink, setManualLink] = useState(false)
  const publicUrl = item
    ? `https://${domain}/?item=${encodeURIComponent(item.id)}`
    : `https://${domain}/`
  const share = async () => {
    if (mode === "preview") {
      setNotice("Preview only — no link was shared or copied.")
      return
    }
    setSharing(true)
    const result = await shareStorefrontLink(
      {
        title: item ? `${item.name} · ${business.name}` : business.name,
        url: publicUrl,
      },
      {
        share: navigator.share ? (input) => navigator.share(input) : undefined,
        copy: navigator.clipboard
          ? (value) => navigator.clipboard.writeText(value)
          : undefined,
      },
    )
    setSharing(false)
    if (result === "shared" || result === "copied")
      events.track("storefront_link_shared", { status: result })
    setNotice(
      result === "shared"
        ? "Link shared."
        : result === "copied"
          ? "Link copied."
          : result === "unavailable"
            ? "Copy this shop link:"
            : "",
    )
    setManualLink(result === "unavailable")
  }
  return {
    enquiryHref,
    share,
    sharing,
    notice: notice || action.notice,
    manualLink,
    publicUrl,
  }
}

export function TemplateActions({
  domain,
  item,
  selectedOptions,
}: {
  domain: string
  item?: PublicCatalogItem
  /** Option labels currently picked in the item detail; enquiry text only, never authority. */
  selectedOptions?: readonly { name: string }[] | null
}) {
  const { enquiryHref, share, sharing, notice, manualLink, publicUrl } =
    useTemplateActions({ domain, item, selectedOptions })
  return (
    <div className="tf-actions">
      <Button variant="ghost" disabled={sharing} onClick={() => void share()}>
        {item ? "Share item ↗" : "Share ↗"}
      </Button>
      {enquiryHref ? (
        <Button
          variant="ghost"
          render={
            <a
              aria-label="Enquire on WhatsApp"
              href={enquiryHref}
              data-storefront-event="storefront_whatsapp_clicked"
              target="_blank"
              rel="noopener noreferrer"
            >
              Enquire on WhatsApp
            </a>
          }
        >
          WhatsApp ↗
        </Button>
      ) : null}
      {notice ? (
        <output>
          {notice}
          {manualLink ? <a href={publicUrl}>{publicUrl}</a> : null}
        </output>
      ) : null}
    </div>
  )
}

/**
 * The customer's current option picks for a WhatsApp enquiry: public IDs for the
 * server action (it re-resolves them) and the matching labels for the wa.me text.
 * No picks stays the generic item enquiry; more than the contract allows is no action.
 */
export function enquirySelection(
  item: { id: string },
  options: readonly { id: string; name: string }[],
  optionIds: readonly string[],
) {
  const selectedOptions = options.filter((option) =>
    optionIds.includes(option.id),
  )
  if (
    optionIds.length > 20 ||
    new Set(optionIds).size !== optionIds.length ||
    selectedOptions.length !== optionIds.length
  )
    return { action: null, selectedOptions: null }
  return {
    action: {
      type: "whatsappEnquiry" as const,
      itemId: item.id,
      ...(selectedOptions.length
        ? { optionIds: selectedOptions.map((option) => option.id) }
        : {}),
    },
    selectedOptions,
  }
}
