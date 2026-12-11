import {
  cancelStorefrontPreorder,
  readStorefrontPreorderBooking,
} from "@/app/storefront-preorder-actions"
import { PreorderBookingPage } from "@ewatrade/storefront-runtime/features/preorder"
import type { Metadata } from "next"
import { notFound } from "next/navigation"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Your booking",
  robots: { index: false, follow: false },
  // The capability lives in the path; never leak it to other sites.
  referrer: "no-referrer",
}

type Props = { params: Promise<{ token: string }> }

/** A buyer's private preorder booking: only its token opens it, on its own shop's Host. */
export default async function PreorderBookingRoute({ params }: Props) {
  const { token } = await params
  const result = await readStorefrontPreorderBooking(token)
  if (!result.ok || !result.booking) notFound()
  return (
    <PreorderBookingPage
      token={token}
      booking={result.booking}
      actions={{ cancel: cancelStorefrontPreorder }}
    />
  )
}
