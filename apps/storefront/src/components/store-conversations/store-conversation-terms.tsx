"use client"

import { type MutableRefObject, useEffect, useState } from "react"

/** Ready: Terms are published, so the customer can write. Accepted: an
 * agreement is already recorded (the first send records it). */
export type StoreConversationTermsState = { accepted: boolean; ready: boolean }

type TermsStatus = {
  accepted: boolean
  effective: boolean
  effectiveDate: string | null
  version: string | null
}

const legalOrigin = (
  process.env.NEXT_PUBLIC_MARKETING_URL ??
  (process.env.NODE_ENV === "production"
    ? "https://www.ewatrade.com"
    : "https://ewatrade.localhost")
).replace(/\/$/, "")

const ENDPOINT = {
  account: "/api/store-conversations/account/terms",
  guest: "/api/store-conversations/guest-terms",
} as const

/**
 * The one "By sending, you agree" line above the composer (Mobile Quality
 * Workshop 23). Replaces the old agree card for guests and signed-in
 * customers; `acceptRef` records the agreement on the first send.
 */
export function StoreConversationTerms({
  access,
  acceptRef,
  onStateChange,
}: {
  access: "account" | "guest"
  acceptRef: MutableRefObject<(() => Promise<void>) | null>
  onStateChange: (state: StoreConversationTermsState) => void
}) {
  const [status, setStatus] = useState<TermsStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    onStateChange({ accepted: false, ready: false })
    setStatus(null)
    void fetch(ENDPOINT[access], {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Terms status is unavailable.")
        return (await response.json()) as TermsStatus
      })
      .then(setStatus)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setError(
          cause instanceof Error
            ? cause.message
            : "Terms status is unavailable.",
        )
      })
    return () => controller.abort()
  }, [access, onStateChange])

  const accepted = Boolean(status?.effective && status.accepted)
  const version = status?.effective ? status.version : null

  useEffect(() => {
    if (status) onStateChange({ accepted, ready: Boolean(version) })
  }, [status, accepted, version, onStateChange])

  useEffect(() => {
    acceptRef.current = async () => {
      if (accepted) return
      if (!status || !version)
        throw new Error("The ẸwáTrade Terms are not available yet.")
      setError(null)
      const response = await fetch(ENDPOINT[access], {
        body: JSON.stringify(
          access === "account"
            ? { acceptedTerms: true, acknowledgedPrivacyNotice: true, version }
            : { acceptedTerms: true, version },
        ),
        headers: { "content-type": "application/json" },
        method: "POST",
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          message?: string
        }
        const message =
          body.message ?? "Your agreement could not be recorded. Try again."
        setError(message)
        throw new Error(message)
      }
      setStatus({ ...status, accepted: true })
    }
    return () => {
      acceptRef.current = null
    }
  }, [acceptRef, access, accepted, status, version])

  if (!status && !error) return null
  if (accepted) return null
  return (
    <div className="mx-auto mb-2 grid max-w-3xl gap-1 text-center text-xs text-muted-foreground">
      {version ? (
        <p>
          By sending, you agree to the{" "}
          <a
            className="font-semibold text-primary underline"
            href={`${legalOrigin}/terms`}
            rel="noreferrer"
            target="_blank"
          >
            ẸwáTrade Terms
          </a>
          {access === "account" ? (
            <>
              {" "}
              and{" "}
              <a
                className="font-semibold text-primary underline"
                href={`${legalOrigin}/privacy`}
                rel="noreferrer"
                target="_blank"
              >
                Privacy Notice
              </a>
            </>
          ) : null}
          .
        </p>
      ) : status ? (
        <p>
          Posting is paused until the ẸwáTrade Terms are effective. You can
          still read, report, or block this conversation.
        </p>
      ) : null}
      {error ? (
        <p aria-live="polite" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
