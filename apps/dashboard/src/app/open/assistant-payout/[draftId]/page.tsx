import { getServerSession } from "@/lib/session"
import {
  assistantPayoutDraftFormPath,
  assistantPayoutDraftPath,
} from "@ewatrade/assistant/channels/payout-draft-links"
import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: "Finish your payout draft — EwaTrade",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

/** Navigation only. The existing Finance sheet resolves the draft under the current business. */
export default async function AssistantPayoutDraftPage({
  params,
}: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params
  const path = assistantPayoutDraftPath(draftId)
  const target = assistantPayoutDraftFormPath(draftId)
  if (!path || !target) notFound()
  if (!(await getServerSession()))
    redirect(`/login?next=${encodeURIComponent(path)}`)
  redirect(target)
}
