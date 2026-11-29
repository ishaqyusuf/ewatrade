import { StorefrontContent } from "@/components/storefront/storefront-content"
import { manualPaymentUrl, quoteAccessSecret } from "@/lib/storefront-commerce"
import {
  customerView,
  loadCustomerSession,
  loadStorefrontFrame,
} from "@/lib/storefront-pages"
import { prisma } from "@ewatrade/db"
import {
  getStorefrontOrderReceipt,
  getStorefrontServiceReceipt,
  storefrontReceiptDigest,
} from "@ewatrade/db/queries"
import type { ReceiptView } from "@ewatrade/storefront-contracts/receipt"
import type { Metadata } from "next"
import { headers } from "next/headers"
import { notFound } from "next/navigation"

export const dynamic = "force-dynamic"
type Props = { params: Promise<{ token: string }> }

export const metadata: Metadata = {
  title: "Your request",
  robots: { index: false, follow: false },
  // The capability lives in the path; never leak it to other sites.
  referrer: "no-referrer",
}

/** Bank-transfer details while the Order's payment link is open and unpaid. */
function paymentDetails(
  order: {
    paymentStatus: string
    balanceMinor: number
    currencyCode: string
    paymentLink: {
      expiresAt: Date
      bankName: string
      accountName: string
      accountNumber: string
    } | null
  } | null,
): ReceiptView["payment"] {
  const link = order?.paymentLink
  if (!order || !link || order.paymentStatus === "PAID") return null
  return {
    bankName: link.bankName,
    accountName: link.accountName,
    accountNumber: link.accountNumber,
    amountMinor: order.balanceMinor,
    currencyCode: order.currencyCode,
    expiresAt: link.expiresAt.toISOString(),
  }
}

/** Guest receipt: the token must belong to a request of the business behind this Host. */
export default async function ReceiptPage({ params }: Props) {
  const { token } = await params
  const host = (await headers()).get("host") ?? ""
  // Independent reads run together; the order lookup is host-scoped, so it
  // reveals nothing before the publication checks below.
  const [{ load, storefront }, session, order, orderOwner] = await Promise.all([
    loadStorefrontFrame("receipt"),
    loadCustomerSession(),
    getStorefrontOrderReceipt(prisma, { host, token }),
    prisma.storefrontOrderRequest.findFirst({
      where: { receiptTokenDigest: storefrontReceiptDigest(token) },
      select: { customerId: true },
    }),
  ])
  if (
    load.status !== "ready" ||
    !load.snapshot.resources.commerce ||
    !storefront
  )
    notFound()
  const whatsapp = storefront.whatsAppPhone
  let receipt: ReceiptView | null = null
  if (order) {
    const owner = orderOwner
    receipt = {
      token,
      kind: "order",
      reference: order.reference,
      businessName: order.businessName,
      stage: order.stage,
      lifecycle: order.lifecycle,
      cancelReason: order.cancelReason,
      revision: order.revision,
      createdAt: order.createdAt,
      customerName: order.customerName,
      staffResponse: order.staffResponse,
      messages: order.messages,
      currencyCode: order.currencyCode,
      lines: order.lines.map((line) => ({
        key: line.offeringId,
        itemId: line.itemId,
        preorder: line.preorder,
        name: line.itemName,
        option: line.optionName === line.itemName ? "" : line.optionName,
        quantity: line.quantity.replace(/\.?0+$/, "") || line.quantity,
        unitLabel: line.unitLabel,
        unitPriceMinor: line.observedUnitPriceMinor,
      })),
      fulfilment: order.fulfilment as "pickup" | "delivery",
      deliveryAddress: order.deliveryAddress,
      preferredDate: order.preferredDate,
      observedSubtotalMinor: order.observedSubtotalMinor,
      order: order.order
        ? {
            orderNumber: order.order.orderNumber,
            status: order.order.status,
            paymentStatus: order.order.paymentStatus,
            totalMinor: order.order.totalMinor,
            paidMinor: order.order.paidMinor,
            balanceMinor: order.order.balanceMinor,
            currencyCode: order.order.currencyCode,
            subtotalMinor: order.order.subtotalMinor,
            deliveryFeeMinor: order.order.deliveryFeeMinor,
            paymentReport: order.order.paymentReport
              ? {
                  status: order.order.paymentReport.status,
                  claimedAmountMinor:
                    order.order.paymentReport.claimedAmountMinor,
                }
              : null,
          }
        : null,
      payment: paymentDetails(order.order),
      paymentExpired: order.order?.paymentLinkExpired ?? false,
      paymentUrl: manualPaymentUrl(order.order?.paymentLink ?? null),
      businessWhatsApp: whatsapp,
      canLinkToAccount: Boolean(
        session &&
          owner &&
          owner.customerId !== session.customer.id &&
          !owner.customerId,
      ),
    }
  } else {
    const service = await getStorefrontServiceReceipt(prisma, {
      host,
      token,
      quoteSecret: quoteAccessSecret(),
    })
    if (!service) notFound()
    const owner = await prisma.storefrontServiceRequestContext.findFirst({
      where: { receiptTokenDigest: storefrontReceiptDigest(token) },
      select: { customerId: true },
    })
    receipt = {
      token,
      kind: "service",
      reference: service.reference,
      businessName: service.businessName,
      stage: service.stage,
      lifecycle: service.lifecycle,
      cancelReason: service.cancelReason,
      revision: service.revision,
      createdAt: service.createdAt,
      customerName: service.customerName,
      staffResponse: service.staffResponse,
      messages: service.messages,
      currencyCode: service.lines[0]?.currencyCode ?? storefront.currencyCode,
      lines: service.lines.map((line) => ({
        key: line.offeringId,
        itemId: line.itemId,
        name: line.serviceName,
        option: line.optionName === line.serviceName ? "" : line.optionName,
        quantity: line.quantity.replace(/\.?0+$/, "") || line.quantity,
        unitLabel: null,
        unitPriceMinor: line.priceMinor,
      })),
      preferredDate: service.preferredDate,
      preferredTime: service.preferredTime,
      preferenceTimezone: service.preferenceTimezone,
      collectionAddress: service.collectionAddress,
      details: service.details,
      quote: service.quote
        ? {
            versionId: service.quote.versionId,
            status: service.quote.status,
            totalMinor: service.quote.totalMinor,
            feeMinor: service.quote.feeMinor,
            currencyCode: service.quote.currencyCode,
            note: service.quote.note,
            expiresAt: service.quote.expiresAt,
            lines: service.quote.lines.map((line) => ({
              name: line.name,
              option: line.option,
              quantity: line.quantity,
              totalMinor: line.totalMinor,
            })),
            acceptUrl: service.quote.acceptToken
              ? `/service-quote/${encodeURIComponent(service.quote.acceptToken)}`
              : null,
          }
        : null,
      appointment: service.appointment
        ? {
            status: service.appointment.status,
            startsAt: service.appointment.startsAt,
            endsAt: service.appointment.endsAt,
            timezone: service.appointment.timezone,
            serviceName: service.appointment.serviceName,
          }
        : null,
      order: service.order
        ? {
            orderNumber: service.order.orderNumber,
            status: service.order.status,
            paymentStatus: service.order.paymentStatus,
            totalMinor: service.order.totalMinor,
            paidMinor: service.order.paidMinor,
            balanceMinor: service.order.balanceMinor,
            currencyCode: service.order.currencyCode,
            paymentReport: service.order.paymentReport
              ? {
                  status: service.order.paymentReport.status,
                  claimedAmountMinor:
                    service.order.paymentReport.claimedAmountMinor,
                }
              : null,
          }
        : null,
      payment: paymentDetails(service.order),
      paymentExpired: service.order?.paymentLinkExpired ?? false,
      paymentUrl: manualPaymentUrl(service.order?.paymentLink ?? null),
      businessWhatsApp: whatsapp,
      canLinkToAccount: Boolean(session && owner && !owner.customerId),
    }
  }
  return (
    <StorefrontContent
      snapshot={load.snapshot}
      pageKey="home"
      customer={customerView(session)}
      route={{ kind: "receipt", receipt }}
    />
  )
}
