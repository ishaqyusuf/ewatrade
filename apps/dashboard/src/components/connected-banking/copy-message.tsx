"use client"
import { Mail01Icon, ServerStack01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  MONNIFY_ALLOWLIST_ADDRESS,
  MONNIFY_SUPPORT_EMAIL,
} from "./connected-banking-model"
import { CopyButton, ExternalLink } from "./connected-banking-parts"

/** The ready-to-send request, with the business name filled in. */
export function CopyMessage({ message }: { message: string }) {
  return (
    <figure className="m-0 flex flex-wrap items-start gap-2.5 rounded-r-lg border-l-[3px] border-primary bg-muted px-3.5 py-3">
      <blockquote className="m-0 min-w-0 flex-1 basis-56 text-[13.5px] leading-relaxed">
        {message}
      </blockquote>
      <CopyButton text={message} label="message" className="ml-auto" />
    </figure>
  )
}

/** EwaTrade's server address for Monnify's allowlist, when it is known. */
export function AllowlistAddress() {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2.5">
        <HugeiconsIcon
          icon={ServerStack01Icon}
          className="size-5 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="grid min-w-0 flex-1">
          <small className="text-xs text-muted-foreground">
            EwaTrade server address
          </small>
          {MONNIFY_ALLOWLIST_ADDRESS ? (
            <b className="font-mono text-sm tabular-nums">
              {MONNIFY_ALLOWLIST_ADDRESS}
            </b>
          ) : (
            <span className="text-sm">
              Not published yet. Ask EwaTrade support for the current address
              before you email Monnify.
            </span>
          )}
        </span>
        {MONNIFY_ALLOWLIST_ADDRESS ? (
          <CopyButton text={MONNIFY_ALLOWLIST_ADDRESS} label="address" />
        ) : null}
      </div>
      <ExternalLink href={`mailto:${MONNIFY_SUPPORT_EMAIL}`} icon={Mail01Icon}>
        {MONNIFY_SUPPORT_EMAIL}
      </ExternalLink>
    </div>
  )
}
