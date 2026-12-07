import "@/components/shop-web/shop-web.css"
import { ShopOrder } from "@/components/shop-web/shop-order"
import { orderNumber } from "@/lib/shop-web/core"
import { loadShopPage, shopApiForPage } from "@/lib/shop-web/load"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

type Props = {
  params: Promise<{ token: string; orderId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export const metadata: Metadata = {
  title: "Your order · Shop with ẸwáTrade",
  robots: { index: false, follow: false },
}

/** One in-store order on the web: scan, Pay at the till, the QR. */
export default async function ShopOrderPage({ params, searchParams }: Props) {
  const { token, orderId } = await params
  const search = await searchParams
  const page = await loadShopPage(token)
  if (page.kind !== "shop" || !page.shop.inStore) redirect(`/s/${token}`)
  const api = await shopApiForPage()
  if (!api) redirect(`/s/${token}?tab=instore`)
  const [detail, status] = await Promise.all([
    api.shop.orders.detail.query({ orderId }).catch(() => null),
    api.shopping.secure.status.query().catch(() => null),
  ])
  if (!detail || detail.order.tenantId !== page.shop.businessId)
    redirect(`/s/${token}?tab=instore`)
  return (
    <div className="sw">
      <ShopOrder
        shop={page.shop}
        order={{
          id: detail.order.id,
          number: orderNumber(detail.order.id),
          status: detail.order.status,
          till: detail.order.till
            ? { qrValue: detail.order.till.qrValue }
            : null,
        }}
        lines={detail.lines.map((line) => ({
          clientLineId: line.clientLineId,
          offeringId: line.offeringId,
          barcode: line.barcode,
          name: line.name,
          detail: line.detail,
          unitName: line.unitName,
          quantity: line.quantity,
          unitPriceMinor: line.unitPriceMinor,
          removedAt: line.removedAt
            ? new Date(line.removedAt).toISOString()
            : null,
        }))}
        secured={status?.secured ?? false}
        openScanner={search.scan === "1"}
      />
    </div>
  )
}
