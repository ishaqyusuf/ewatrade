import { useCustomerTRPC } from "@/trpc/customer-client"
import { useMutation, useQuery } from "@tanstack/react-query"
import { type MutableRefObject, useEffect, useState } from "react"
import {
  CustomerConversationTermsNotice,
  type CustomerConversationTermsState,
} from "./customer-conversation-terms-notice"

/** Guest chat Terms: a "By sending, you agree" line until the first send
 * records the agreement through `acceptRef`. */
export function CustomerConversationGuestTerms({
  acceptRef,
  onStateChange,
}: {
  acceptRef: MutableRefObject<(() => Promise<void>) | null>
  onStateChange: (state: CustomerConversationTermsState) => void
}) {
  const trpc = useCustomerTRPC()
  const status = useQuery(
    trpc.serviceCommerce.mobileGuestTermsStatus.queryOptions(),
  )
  const accept = useMutation(
    trpc.serviceCommerce.mobileAcceptGuestTerms.mutationOptions(),
  )
  const [error, setError] = useState<string | null>(null)
  const accepted = status.data?.accepted === true
  const version = status.data?.effective ? status.data.version : null

  useEffect(() => {
    onStateChange({
      accepted: !status.isFetching && accepted,
      ready: !status.isFetching && (accepted || Boolean(version)),
    })
  }, [onStateChange, accepted, version, status.isFetching])

  useEffect(() => {
    acceptRef.current = async () => {
      if (accepted) return
      if (!version) throw new Error("The ẸwáTrade Terms are not available yet.")
      setError(null)
      try {
        await accept.mutateAsync({ acceptedTerms: true, version })
        await status.refetch()
      } catch (cause) {
        const message =
          cause instanceof Error
            ? cause.message
            : "Terms could not be recorded."
        setError(message)
        throw cause
      }
    }
    return () => {
      acceptRef.current = null
    }
  }, [acceptRef, accept, accepted, status, version])

  if (status.isLoading || accepted) return null
  return (
    <CustomerConversationTermsNotice
      error={error ?? (status.isError ? "Terms status is unavailable." : null)}
      paused={!version && !status.isError}
      withPrivacy={false}
    />
  )
}
