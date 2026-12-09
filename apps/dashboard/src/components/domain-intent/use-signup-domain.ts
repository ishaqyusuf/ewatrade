"use client"

import { useTRPC } from "@/trpc/client"
import {
  type DomainIntentCarry,
  clearDomainIntentCarry,
  readDomainIntentCarry,
  resolveDomainIntentCarry,
  writeDomainIntentCarry,
} from "@ewatrade/onboarding/lib/domain-intent-carry"
import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { claimFailureKeepsToken } from "./model"

/**
 * `/setup`, right after the account exists: claim the domain intent carried
 * from `/signup?domain=&intent=` once. Returns the domain to name in the
 * frame (null when there is none or the token was dropped).
 */
export function useSignupDomain() {
  const trpc = useTRPC()
  const [carry, setCarry] = useState<DomainIntentCarry | null>(null)
  const started = useRef(false)
  // Callbacks live on the mutation, not on mutate(): a remount (dev Strict
  // Mode, the setup query settling) would otherwise drop them.
  const claim = useMutation(
    trpc.domainIntent.claim.mutationOptions({
      onSuccess: (intent, input) => {
        const saved = readDomainIntentCarry()
        if (!saved || saved.token !== input.token) return
        const next = { ...saved, domain: intent.domain, claimed: true }
        writeDomainIntentCarry(next)
        setCarry(next)
      },
      onError: (cause) => {
        if (claimFailureKeepsToken(cause)) return
        clearDomainIntentCarry()
        setCarry(null)
      },
    }),
  )
  const { mutate } = claim
  useEffect(() => {
    if (started.current) return
    started.current = true
    // `?domain=&intent=` arrives here too when an Owner with unfinished
    // setup picked a domain on the website.
    const saved = resolveDomainIntentCarry(window.location.search)
    if (!saved) return
    setCarry(saved)
    if (saved.claimed) return
    mutate({ token: saved.token })
  }, [mutate])
  return {
    domain: carry?.domain ?? null,
    carry,
    clear: () => {
      clearDomainIntentCarry()
      setCarry(null)
    },
  }
}
