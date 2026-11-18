import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery } from "@tanstack/react-query"
import { type MutableRefObject, useEffect, useState } from "react"
import {
  CustomerConversationTermsNotice,
  type CustomerConversationTermsState,
} from "./customer-conversation-terms-notice"

/** Signed-in customer chat Terms: same "By sending" line as guests; the first
 * send records Terms and the Privacy Notice for the current version. */
export function CustomerConversationAccountTerms({
  acceptRef,
  onStateChange,
}: {
  acceptRef: MutableRefObject<(() => Promise<void>) | null>
  onStateChange: (state: CustomerConversationTermsState) => void
}) {
  const trpc = useTRPC()
  const status = useQuery(
    trpc.accountPrivacy.legalStatus.queryOptions(undefined, { retry: false }),
  )
  const accept = useMutation(
    trpc.accountPrivacy.acceptLegalDocuments.mutationOptions(),
  )
  const [error, setError] = useState<string | null>(null)
  const effective = status.data?.effective === true
  const accepted = effective && status.data?.accepted === true
  const version = effective ? status.data?.version : null

  useEffect(() => {
    onStateChange({ accepted, ready: Boolean(version) })
  }, [onStateChange, accepted, version])

  useEffect(() => {
    acceptRef.current = async () => {
      if (accepted) return
      if (!version) throw new Error("The ẸwáTrade Terms are not available yet.")
      setError(null)
      try {
        await accept.mutateAsync({
          version,
          surface: "mobile",
          acceptedTerms: true,
          acknowledgedPrivacyNotice: true,
        })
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
      withPrivacy
    />
  )
}
