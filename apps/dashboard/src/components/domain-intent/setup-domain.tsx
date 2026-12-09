"use client"

import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { DomainConnection } from "./domain-connection"
import { DomainPayment } from "./domain-payment"
import "./domain-intent.css"

export function SetupDomain(props: {
  intentId: string | null
  domainOrderId: string | null
  storeName: string
}) {
  return (
    <div className="dx-standalone">
      <header className="dx dx-brand">
        <a href="/" aria-label="EwaTrade dashboard">
          <img
            src="/brand/ewatrade-logo-precision-rise-v1.svg"
            alt="ẸwáTrade"
            width={132}
            height={29}
          />
        </a>
      </header>
      <SetupDomainContent {...props} />
    </div>
  )
}

function SetupDomainContent({
  intentId,
  domainOrderId,
  storeName,
}: {
  intentId: string | null
  domainOrderId: string | null
  storeName: string
}) {
  const trpc = useTRPC()
  const router = useRouter()
  // Without ?intent= (an old bookmark), use the business's current intent.
  const current = useQuery({
    ...trpc.domainIntent.current.queryOptions(undefined),
    enabled: !intentId,
    retry: false,
  })
  const id = intentId ?? current.data?.id ?? null
  // Same query DomainPayment and DomainConnection read, so no extra request.
  const intent = useQuery({
    ...trpc.domainIntent.current.queryOptions({ intentId: id ?? "" }),
    enabled: Boolean(id),
    retry: false,
  })
  const toDashboard = () => {
    router.replace("/")
    router.refresh()
  }
  useEffect(() => {
    if (!intentId && current.isFetched && !current.data) router.replace("/")
  }, [intentId, current.isFetched, current.data, router])

  if (!id)
    return (
      <div className="dx">
        <div className="dx-page">
          <p className="dx-status">
            <span className="dx-spin" aria-hidden="true" /> Loading your domain…
          </p>
        </div>
      </div>
    )
  // Paid already (Back button, email, bookmark): show the real progress.
  if (domainOrderId || intent.data?.status === "PAID")
    return (
      <DomainConnection
        intentId={id}
        storeName={storeName}
        onDone={toDashboard}
      />
    )
  return (
    <DomainPayment
      key={id}
      intentId={id}
      surface="page"
      storeName={storeName}
      onExit={toDashboard}
      onPaid={({ intentId: paidId, orderId }) =>
        router.replace(
          `/setup/domain?intent=${encodeURIComponent(paidId)}${orderId ? `&domainOrderId=${encodeURIComponent(orderId)}` : "&domainOrderId=paid"}`,
        )
      }
      onIntentChange={(newId) =>
        router.replace(`/setup/domain?intent=${encodeURIComponent(newId)}`)
      }
      onSearchAgain={(name) =>
        router.push(`/settings/domains?q=${encodeURIComponent(name)}`)
      }
    />
  )
}
