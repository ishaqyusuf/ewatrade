"use client"

import { useTRPC } from "@/trpc/client"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { settingsIntentParams } from "./model"

/**
 * Existing business, signed in from the marketing site:
 * `/settings/domains?domain=<name>&intent=<token>`. Claims the token for the
 * active business (the business switcher decides which one) and opens the
 * payment sheet. The token leaves the address bar either way; a bad, expired
 * or used token falls back to searching the same name.
 */
export function useSettingsDomainIntent() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const router = useRouter()
  const params = useSearchParams()
  const [notice, setNotice] = useState("")
  const [fallbackQuery, setFallbackQuery] = useState("")
  const started = useRef(false)
  const incoming = settingsIntentParams(new URLSearchParams(params.toString()))
  const token = incoming?.token ?? null
  const domain = incoming?.domain ?? ""
  const domainRef = useRef(domain)
  domainRef.current = domain || domainRef.current
  // Callbacks live on the mutation so a remount can't drop them.
  const claim = useMutation(
    trpc.domainIntent.claimForCurrentBusiness.mutationOptions({
      onSuccess: (intent) => {
        setNotice("")
        void queryClient.invalidateQueries(trpc.domainIntent.pathFilter())
        router.replace(
          `/settings/domains?domainMode=pay&domainIntentId=${encodeURIComponent(intent.id)}`,
        )
      },
      onError: (cause) => {
        const name = domainRef.current
        setNotice(
          cause.data?.code === "PRECONDITION_FAILED" &&
            /store/i.test(cause.message)
            ? cause.message
            : name
              ? `That domain link has expired or was already used. Search for ${name} below.`
              : "That domain link has expired or was already used. Search below.",
        )
        setFallbackQuery(name)
        router.replace(
          name
            ? `/settings/domains?q=${encodeURIComponent(name)}`
            : "/settings/domains",
        )
      },
    }),
  )
  const { mutate } = claim
  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    setNotice(
      domain ? `Getting ${domain} ready…` : "Getting your domain ready…",
    )
    mutate({ token })
  }, [token, domain, mutate])
  return {
    notice,
    query: params.get("q")?.trim().slice(0, 80) || fallbackQuery,
  }
}
