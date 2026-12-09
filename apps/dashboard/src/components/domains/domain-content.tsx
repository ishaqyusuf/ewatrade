"use client"

import { DomainPayment } from "@/components/domain-intent/domain-payment"
import { useDomainParams } from "@/hooks/use-domain-params"
import { useTRPC } from "@/trpc/client"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { DomainDetails } from "./domain-details"
import { DomainProgress } from "./domain-progress"
import { DomainPurchaseFlow } from "./domain-purchase-flow"

export function DomainContent({
  store,
}: {
  store: { id: string; name: string }
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const router = useRouter()
  const { domainId, domainIntentId, mode, setParams } = useDomainParams()
  const domains = useQuery(trpc.domains.list.queryOptions({}))
  const selected =
    domains.data?.find((domain) => domain.id === domainId) ?? null

  if (mode === "pay" && domainIntentId)
    return (
      <DomainPayment
        intentId={domainIntentId}
        surface="sheet"
        storeName={store.name}
        onExit={() => {
          void queryClient.invalidateQueries(trpc.domainIntent.pathFilter())
          void setParams(null)
        }}
        onPaid={({ intentId, orderId }) =>
          orderId
            ? void setParams({ domainMode: "progress", domainOrderId: orderId })
            : router.push(
                `/setup/domain?intent=${encodeURIComponent(intentId)}&domainOrderId=paid`,
              )
        }
        onIntentChange={(id) =>
          void setParams({ domainMode: "pay", domainIntentId: id })
        }
        onSearchAgain={(name) => {
          // Close through nuqs first: a bare router.replace left the sheet
          // open over the search it had just filled in.
          void queryClient.invalidateQueries(trpc.domainIntent.pathFilter())
          void setParams(null).then(() =>
            router.replace(`/settings/domains?q=${encodeURIComponent(name)}`),
          )
        }}
      />
    )
  if (mode === "buy") return <DomainPurchaseFlow store={store} />
  if (mode === "progress") return <DomainProgress />
  return <DomainDetails domain={selected} />
}
