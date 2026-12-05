"use client"

import { DomainSearchPanel } from "@/components/domain-intent/domain-search-panel"
import { SavedDomainIntent } from "@/components/domain-intent/saved-domain-intent"
import { useSettingsDomainIntent } from "@/components/domain-intent/use-settings-domain-intent"
import {
  SettingsHeader,
  SettingsPage,
} from "@/components/settings/settings-page"
import { useDomainParams } from "@/hooks/use-domain-params"
import { Button } from "@ewatrade/ui"
import { Suspense, useRef } from "react"
import { DomainList, DomainListSkeleton } from "./domain-list"

/**
 * Settings → Domains: connect your own address (modal), find and buy one
 * (Workshop direction 03 search with a store preview), and pay for a domain
 * saved from the marketing site (`?domain=&intent=` after sign-in).
 */
export function DomainsDirectory({
  freeAddress,
  storeName,
}: {
  freeAddress: string
  storeName: string
}) {
  const { setParams } = useDomainParams()
  const searchInput = useRef<HTMLInputElement>(null)
  const incoming = useSettingsDomainIntent()
  const openPay = (intentId: string) =>
    void setParams({ domainMode: "pay", domainIntentId: intentId })
  return (
    <SettingsPage>
      <SettingsHeader
        title="Domains"
        actions={
          <>
            <Button onClick={() => void setParams({ domainMode: "connect" })}>
              Connect your own
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                searchInput.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "center",
                })
                searchInput.current?.focus({ preventScroll: true })
              }}
            >
              Buy one
            </Button>
          </>
        }
      />
      {incoming.notice ? (
        <output className="mb-4 block rounded-[var(--ui-radius-control)] bg-muted p-4 text-sm">
          {incoming.notice}
        </output>
      ) : null}
      <Suspense fallback={<DomainListSkeleton />}>
        <DomainList
          freeAddress={freeAddress}
          extra={<SavedDomainIntent onPay={openPay} />}
        />
      </Suspense>
      <DomainSearchPanel
        key={incoming.query}
        ref={searchInput}
        storeName={storeName}
        initialQuery={incoming.query}
        onPay={openPay}
      />
    </SettingsPage>
  )
}
