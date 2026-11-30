// Customer-facing emails for storefront orders and service requests. One
// layout, one content table: each kind sets a title, a status sentence and
// which blocks show (payment details, reason). The business is the sender in
// voice; EwaTrade only appears in the footer.

import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "@react-email/components"
import type { CSSProperties } from "react"

import {
  emailFonts,
  emailPalette,
  warmDeskResponsiveCss,
  warmDeskStyles,
} from "../components/theme"
import { renderEmailMarkup } from "../src/render"

export const STOREFRONT_CUSTOMER_EMAIL_KINDS = [
  "request_received",
  "approved",
  "payment_claim_received",
  "payment_confirmed",
  "payment_claim_rejected",
  "ready_for_pickup",
  "out_for_delivery",
  "completed",
  "declined",
  "cancelled",
  "quote_sent",
] as const

export type StorefrontCustomerEmailKind =
  (typeof STOREFRONT_CUSTOMER_EMAIL_KINDS)[number]

export type StorefrontCustomerEmailBusiness = {
  name: string
  /** Absolute http(s) URL; anything else falls back to the name. */
  logoUrl?: string | null
  /** Used as reply-to when it is a valid address. */
  contactEmail?: string | null
  contactPhone?: string | null
}

export type StorefrontCustomerEmailLine = {
  name: string
  /** Option, variant or size, e.g. "Large". */
  detail?: string | null
  /** Decimal strings from the database are accepted ("2.000000"). */
  quantity: number | string
  unitPriceMinor?: number | null
  /** Line total in minor units; falls back to quantity × unit price. */
  totalMinor?: number | null
}

export type StorefrontCustomerEmailOrder = {
  /** Stable id for the order or request; used in the idempotency key. */
  id: string
  /** Customer-facing reference. */
  reference: string
  /** "service" words it as a request instead of an order. */
  requestType?: "order" | "service"
  customerName?: string | null
  lines: StorefrontCustomerEmailLine[]
  /** Minor units (kobo). Omitted → "To be confirmed". */
  totalMinor?: number | null
  currencyCode?: string
  fulfilment?: "pickup" | "delivery" | null
  /** Delivery fee in minor units, shown as its own line above the total. */
  deliveryFeeMinor?: number | null
}

export type StorefrontCustomerEmailPayment = {
  amountMinor?: number | null
  /** Hosted payment page; becomes the main button on `approved`. */
  paymentUrl?: string | null
  bankName?: string | null
  accountName?: string | null
  accountNumber?: string | null
  instructions?: string | null
  /** e.g. "Pay by 2 Dec, 6:00 PM". */
  dueLabel?: string | null
}

export type StorefrontCustomerEmailInput = {
  kind: StorefrontCustomerEmailKind
  business: StorefrontCustomerEmailBusiness
  order: StorefrontCustomerEmailOrder
  receiptUrl: string
  payment?: StorefrontCustomerEmailPayment | null
  reason?: string | null
}

export type StorefrontCustomerEmailContent = {
  subject: string
  html: string
  text: string
}

const LINE_LIMIT = 5

type Tone = "attention" | "live" | "neutral"

type KindCopy = {
  subject: string
  title: string
  status: string
  statusLabel: string
  tone: Tone
  showPayment?: boolean
  showReason?: boolean
  buttonLabel: string
}

function nouns(order: StorefrontCustomerEmailOrder) {
  const service = order.requestType === "service"
  return {
    noun: service ? "request" : "order",
    Noun: service ? "Request" : "Order",
  }
}

function getCopy(input: StorefrontCustomerEmailInput): KindCopy {
  const { noun, Noun } = nouns(input.order)
  const business = cleanInline(input.business.name) || "The shop"
  const ref = cleanInline(input.order.reference)
  const amount = formatAmount(
    input.payment?.amountMinor ?? input.order.totalMinor,
    input.order.currencyCode,
  )

  switch (input.kind) {
    case "request_received":
      return {
        subject: `${Noun} ${ref} received`,
        title: `We got your ${noun}.`,
        status: `${business} has your ${noun} and will confirm the price and next steps soon.`,
        statusLabel: "Received",
        tone: "neutral",
        buttonLabel: `View ${noun}`,
      }
    case "approved":
      return {
        subject: `${Noun} ${ref} confirmed: payment details`,
        title: `Your ${noun} is confirmed.`,
        status: amount
          ? `Pay ${amount} to complete your ${noun}.`
          : `Follow the payment details below to complete your ${noun}.`,
        statusLabel: "Confirmed",
        tone: "live",
        showPayment: true,
        buttonLabel: "View receipt",
      }
    case "payment_claim_received":
      return {
        subject: `We're checking your payment for ${ref}`,
        title: "We're checking your payment.",
        status: `${business} will confirm once your payment${amount ? ` of ${amount}` : ""} arrives.`,
        statusLabel: "Checking payment",
        tone: "neutral",
        buttonLabel: "View receipt",
      }
    case "payment_confirmed":
      return {
        subject: `Payment received for ${ref}`,
        title: "Payment received.",
        status: `${business} has confirmed your payment${amount ? ` of ${amount}` : ""}.`,
        statusLabel: "Paid",
        tone: "live",
        buttonLabel: "View receipt",
      }
    case "payment_claim_rejected":
      return {
        subject: `We couldn't confirm your payment for ${ref}`,
        title: "We couldn't confirm your payment.",
        status: `${business} hasn't found your payment yet. Check the details and try again, or reply to this email.`,
        statusLabel: "Payment not confirmed",
        tone: "attention",
        showPayment: true,
        showReason: true,
        buttonLabel: "View receipt",
      }
    case "ready_for_pickup":
      return {
        subject: `${Noun} ${ref} is ready for pickup`,
        title: `Your ${noun} is ready for pickup.`,
        status: `Collect it from ${business}. Bring your reference, ${ref}.`,
        statusLabel: "Ready for pickup",
        tone: "live",
        buttonLabel: "View receipt",
      }
    case "out_for_delivery":
      return {
        subject: `${Noun} ${ref} is on its way`,
        title: `Your ${noun} is on its way.`,
        status: `${business} has sent your ${noun} out for delivery.`,
        statusLabel: "Out for delivery",
        tone: "live",
        buttonLabel: "View receipt",
      }
    case "completed":
      return {
        subject: `${Noun} ${ref} is complete`,
        title: `Your ${noun} is complete.`,
        status: `Thanks for choosing ${business}.`,
        statusLabel: "Completed",
        tone: "live",
        buttonLabel: "View receipt",
      }
    case "declined":
      return {
        subject: `${business} couldn't take ${noun} ${ref}`,
        title: `${business} couldn't take your ${noun}.`,
        status: `Your ${noun} won't go ahead and you have not been charged.`,
        statusLabel: "Declined",
        tone: "attention",
        showReason: true,
        buttonLabel: `View ${noun}`,
      }
    case "cancelled":
      return {
        subject: `${Noun} ${ref} was cancelled`,
        title: `Your ${noun} was cancelled.`,
        status: `${business} has cancelled this ${noun}. Reply to this email if you have questions.`,
        statusLabel: "Cancelled",
        tone: "attention",
        showReason: true,
        buttonLabel: `View ${noun}`,
      }
    case "quote_sent":
      return {
        subject: `Your quote for ${ref} is ready`,
        title: "Your quote is ready.",
        status: amount
          ? `${business} quoted ${amount}. Review it and accept to go ahead.`
          : `${business} sent a quote. Review it and accept to go ahead.`,
        statusLabel: "Quote sent",
        tone: "neutral",
        buttonLabel: "View quote",
      }
  }
}

/** Replace control characters (optionally keeping "\n") with spaces. */
export function stripControlCharacters(value: string, keepNewlines = false) {
  let out = ""
  for (const char of value) {
    const code = char.charCodeAt(0)
    const control = code < 32 || code === 127
    out += control && !(keepNewlines && char === "\n") ? " " : char
  }
  return out
}

/** Collapse whitespace and drop control characters for single-line text. */
function cleanInline(value: string | null | undefined) {
  return stripControlCharacters(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
}

function cleanBlock(value: string | null | undefined) {
  return stripControlCharacters((value ?? "").replace(/\r\n?/g, "\n"), true)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function safeEmailUrl(value: string | null | undefined) {
  const raw = (value ?? "").trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null
  } catch {
    return null
  }
}

const SYMBOLS: Record<string, string> = { NGN: "₦", USD: "$", GBP: "£" }

export function formatAmount(
  valueMinor: number | null | undefined,
  currencyCode = "NGN",
) {
  if (valueMinor === null || valueMinor === undefined) return null
  if (!Number.isFinite(valueMinor)) return null
  const code = (currencyCode || "NGN").trim().toUpperCase()
  const symbol = SYMBOLS[code] ?? `${code} `
  const minor = Math.trunc(valueMinor)
  const whole = minor % 100 === 0
  const amount = new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: whole ? 0 : 2,
    minimumFractionDigits: whole ? 0 : 2,
  }).format(Math.abs(minor) / 100)
  return `${minor < 0 ? "-" : ""}${symbol}${amount}`
}

function formatQuantity(value: number | string) {
  const parsed = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(parsed)) return cleanInline(String(value))
  return String(Number(parsed.toFixed(3)))
}

function lineTotal(line: StorefrontCustomerEmailLine) {
  if (line.totalMinor !== null && line.totalMinor !== undefined)
    return line.totalMinor
  if (line.unitPriceMinor === null || line.unitPriceMinor === undefined)
    return null
  const quantity = Number(line.quantity)
  return Number.isFinite(quantity)
    ? Math.round(quantity * line.unitPriceMinor)
    : null
}

type SummaryLine = { label: string; amount: string | null }

function summarizeLines(order: StorefrontCustomerEmailOrder) {
  const lines: SummaryLine[] = order.lines.slice(0, LINE_LIMIT).map((line) => {
    const name = cleanInline(line.name) || "Item"
    const detail = cleanInline(line.detail)
    return {
      label: `${formatQuantity(line.quantity)} × ${name}${detail ? ` (${detail})` : ""}`,
      amount: formatAmount(lineTotal(line), order.currencyCode),
    }
  })
  const hidden = order.lines.length - lines.length
  const delivery = order.deliveryFeeMinor
    ? formatAmount(order.deliveryFeeMinor, order.currencyCode)
    : null
  return {
    lines,
    more: hidden > 0 ? `+ ${hidden} more item${hidden === 1 ? "" : "s"}` : null,
    delivery,
    total: formatAmount(order.totalMinor, order.currencyCode),
  }
}

function paymentRows(
  payment: StorefrontCustomerEmailPayment | null | undefined,
  order: StorefrontCustomerEmailOrder,
) {
  if (!payment) return []
  return [
    {
      label: "Amount",
      value: formatAmount(
        payment.amountMinor ?? order.totalMinor,
        order.currencyCode,
      ),
    },
    { label: "Bank", value: cleanInline(payment.bankName) },
    { label: "Account name", value: cleanInline(payment.accountName) },
    { label: "Account number", value: cleanInline(payment.accountNumber) },
    { label: "Due", value: cleanInline(payment.dueLabel) },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value))
}

function contactSentence(business: StorefrontCustomerEmailBusiness) {
  const name = cleanInline(business.name) || "the shop"
  const phone = cleanInline(business.contactPhone)
  if (cleanInline(business.contactEmail))
    return `Questions? Reply to this email to reach ${name}${phone ? ` or call ${phone}` : ""}.`
  if (phone) return `Questions? Call ${name} on ${phone}.`
  return `Questions? Contact ${name} with your reference.`
}

type Model = {
  copy: KindCopy
  businessName: string
  logoUrl: string | null
  reference: string
  Noun: string
  greeting: string | null
  summary: ReturnType<typeof summarizeLines>
  payment: Array<{ label: string; value: string }>
  instructions: string
  paymentUrl: string | null
  reason: string
  receiptUrl: string | null
  primary: { href: string; label: string } | null
  contact: string
}

function buildModel(input: StorefrontCustomerEmailInput): Model {
  const copy = getCopy(input)
  const receiptUrl = safeEmailUrl(input.receiptUrl)
  const showPayment = Boolean(copy.showPayment)
  const paymentUrl = showPayment
    ? safeEmailUrl(input.payment?.paymentUrl)
    : null
  const firstName = cleanInline(input.order.customerName).split(" ")[0]
  const amount = formatAmount(
    input.payment?.amountMinor ?? input.order.totalMinor,
    input.order.currencyCode,
  )
  const primary =
    input.kind === "approved" && paymentUrl
      ? { href: paymentUrl, label: amount ? `Pay ${amount}` : "Pay now" }
      : receiptUrl
        ? { href: receiptUrl, label: copy.buttonLabel }
        : null

  return {
    copy,
    businessName: cleanInline(input.business.name) || "Your shop",
    logoUrl: safeEmailUrl(input.business.logoUrl),
    reference: cleanInline(input.order.reference),
    Noun: nouns(input.order).Noun,
    greeting: firstName ? `Hi ${firstName},` : null,
    summary: summarizeLines(input.order),
    payment: showPayment ? paymentRows(input.payment, input.order) : [],
    instructions: showPayment ? cleanBlock(input.payment?.instructions) : "",
    paymentUrl: input.kind === "approved" ? null : paymentUrl,
    reason: copy.showReason ? cleanBlock(input.reason) : "",
    receiptUrl,
    primary,
    contact: contactSentence(input.business),
  }
}

const s = {
  header: {
    borderBottom: `1px solid ${emailPalette.border}`,
    padding: "22px 28px 18px",
  },
  businessName: {
    color: emailPalette.ink,
    fontSize: "18px",
    fontWeight: 800,
    lineHeight: "24px",
    margin: 0,
  },
  logo: { borderRadius: "6px", display: "block", maxHeight: "40px" },
  content: { padding: "24px 28px 26px" },
  heading: {
    ...warmDeskStyles.heading,
    fontSize: "25px",
    lineHeight: "31px",
    margin: "0 0 12px",
  },
  para: {
    color: emailPalette.ink,
    fontSize: "15px",
    lineHeight: "23px",
    margin: "0 0 16px",
  },
  label: {
    color: emailPalette.muted,
    fontSize: "11px",
    fontWeight: 700,
    letterSpacing: "0.06em",
    lineHeight: "16px",
    margin: "4px 0 8px",
    textTransform: "uppercase",
  },
  cellText: {
    color: emailPalette.ink,
    fontSize: "14px",
    lineHeight: "20px",
    margin: 0,
    overflowWrap: "anywhere",
    wordBreak: "break-word",
  },
  muted: {
    color: emailPalette.muted,
    fontSize: "13px",
    lineHeight: "20px",
    margin: 0,
  },
  row: { borderBottom: `1px solid ${emailPalette.border}` },
  cell: { padding: "9px 0", verticalAlign: "top" },
  box: {
    backgroundColor: emailPalette.quiet,
    borderRadius: "8px",
    margin: "0 0 18px",
    padding: "12px 14px",
  },
  button: {
    backgroundColor: emailPalette.action,
    borderRadius: "6px",
    color: "#ffffff",
    display: "inline-block",
    fontSize: "15px",
    fontWeight: 700,
    lineHeight: "22px",
    padding: "13px 22px",
    textDecoration: "none",
  },
  link: { color: emailPalette.ink, textDecoration: "underline" },
  footer: {
    color: emailPalette.muted,
    fontSize: "11px",
    lineHeight: "18px",
    margin: 0,
    textAlign: "center",
  },
} satisfies Record<string, CSSProperties>

const toneColors: Record<Tone, { background: string; color: string }> = {
  attention: {
    background: emailPalette.warningBackground,
    color: emailPalette.warning,
  },
  live: {
    background: emailPalette.successBackground,
    color: emailPalette.success,
  },
  neutral: { background: emailPalette.quiet, color: emailPalette.muted },
}

function TwoColumn({
  left,
  right,
  strong,
}: {
  left: string
  right: string | null
  strong?: boolean
}) {
  const weight = strong ? 700 : 400
  return (
    <Row style={s.row}>
      <Column style={{ ...s.cell, width: "68%" }}>
        <Text style={{ ...s.cellText, fontWeight: weight }}>{left}</Text>
      </Column>
      <Column
        align="right"
        style={{ ...s.cell, paddingLeft: "12px", width: "32%" }}
      >
        <Text style={{ ...s.cellText, fontWeight: weight, textAlign: "right" }}>
          {right ?? ""}
        </Text>
      </Column>
    </Row>
  )
}

export function StorefrontCustomerEmail({
  input,
}: {
  input: StorefrontCustomerEmailInput
}) {
  const m = buildModel(input)
  const tone = toneColors[m.copy.tone]

  return (
    <Html lang="en">
      <Head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1"
        />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <style>{warmDeskResponsiveCss}</style>
      </Head>
      <Preview>{`${m.copy.title} ${m.copy.status}`}</Preview>
      <Body className="warm-desk-body" style={warmDeskStyles.body}>
        <Container
          className="warm-desk-container"
          data-email-system="storefront-customer"
          style={{ ...warmDeskStyles.container, maxWidth: "520px" }}
        >
          <Section className="warm-desk-header" style={s.header}>
            {m.logoUrl ? (
              <Row>
                <Column style={{ width: "52px" }}>
                  <Img alt="" height="40" src={m.logoUrl} style={s.logo} />
                </Column>
                <Column>
                  <Text style={s.businessName}>{m.businessName}</Text>
                </Column>
              </Row>
            ) : (
              <Text style={s.businessName}>{m.businessName}</Text>
            )}
          </Section>
          <Section className="warm-desk-content" style={s.content}>
            <Text
              style={{
                backgroundColor: tone.background,
                borderRadius: "4px",
                color: tone.color,
                display: "inline-block",
                fontSize: "12px",
                fontWeight: 700,
                lineHeight: "18px",
                margin: "0 0 14px",
                padding: "3px 9px",
              }}
            >
              {`${m.copy.statusLabel} · ${m.reference}`}
            </Text>
            <Heading as="h1" className="warm-desk-heading" style={s.heading}>
              {m.copy.title}
            </Heading>
            {m.greeting ? (
              <Text style={{ ...s.para, margin: "0 0 6px" }}>{m.greeting}</Text>
            ) : null}
            <Text style={s.para}>{m.copy.status}</Text>

            {m.reason ? (
              <Section style={s.box}>
                <Text style={s.label}>Reason</Text>
                <Text style={{ ...s.cellText, whiteSpace: "pre-line" }}>
                  {m.reason}
                </Text>
              </Section>
            ) : null}

            {m.payment.length || m.instructions ? (
              <Section style={s.box}>
                <Text style={s.label}>Payment details</Text>
                {m.payment.map((row) => (
                  <Text
                    key={row.label}
                    style={{ ...s.cellText, margin: "0 0 4px" }}
                  >
                    <span style={{ color: emailPalette.muted }}>
                      {row.label}:{" "}
                    </span>
                    <strong>{row.value}</strong>
                  </Text>
                ))}
                {m.instructions ? (
                  <Text
                    style={{
                      ...s.muted,
                      margin: "8px 0 0",
                      whiteSpace: "pre-line",
                    }}
                  >
                    {m.instructions}
                  </Text>
                ) : null}
                {m.paymentUrl ? (
                  <Text style={{ ...s.cellText, margin: "8px 0 0" }}>
                    <Link href={m.paymentUrl} style={s.link}>
                      Pay online
                    </Link>
                  </Text>
                ) : null}
              </Section>
            ) : null}

            <Text style={s.label}>{`${m.Noun} ${m.reference}`}</Text>
            <Section
              style={{
                borderTop: `1px solid ${emailPalette.border}`,
                margin: "0 0 20px",
              }}
            >
              {m.summary.lines.map((line, index) => (
                <TwoColumn
                  key={`${line.label}-${index}`}
                  left={line.label}
                  right={line.amount}
                />
              ))}
              {m.summary.more ? (
                <TwoColumn left={m.summary.more} right={null} />
              ) : null}
              {m.summary.delivery ? (
                <TwoColumn left="Delivery" right={m.summary.delivery} />
              ) : null}
              <TwoColumn
                left="Total"
                right={m.summary.total ?? "To be confirmed"}
                strong
              />
            </Section>

            {m.primary ? (
              <Section style={{ margin: "0 0 16px" }}>
                <Button href={m.primary.href} style={s.button}>
                  {m.primary.label}
                </Button>
              </Section>
            ) : null}
            {m.primary && m.receiptUrl && m.primary.href !== m.receiptUrl ? (
              <Text style={{ ...s.muted, margin: "0 0 16px" }}>
                <Link href={m.receiptUrl} style={s.link}>
                  View receipt
                </Link>
              </Text>
            ) : null}

            <Hr
              style={{ borderColor: emailPalette.border, margin: "4px 0 14px" }}
            />
            <Text style={s.muted}>{m.contact}</Text>
          </Section>
        </Container>
        <Container
          style={{ margin: "0 auto", maxWidth: "520px", width: "100%" }}
        >
          <Section style={{ padding: "14px 12px" }}>
            <Text style={{ ...s.footer, fontFamily: emailFonts.sans }}>
              {`Sent for ${m.businessName} by EwaTrade.`}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  )
}

function renderText(m: Model) {
  const out: string[] = [
    m.businessName,
    "",
    `${m.copy.statusLabel} · ${m.reference}`,
    m.copy.title,
    "",
    ...(m.greeting ? [m.greeting] : []),
    m.copy.status,
  ]
  if (m.reason) out.push("", "Reason:", m.reason)
  if (m.payment.length || m.instructions || m.paymentUrl) {
    out.push("", "Payment details:")
    for (const row of m.payment) out.push(`${row.label}: ${row.value}`)
    if (m.instructions) out.push(m.instructions)
    if (m.paymentUrl) out.push(`Pay online: ${m.paymentUrl}`)
  }
  out.push("", `${m.Noun} ${m.reference}:`)
  for (const line of m.summary.lines)
    out.push(
      line.amount ? `- ${line.label}: ${line.amount}` : `- ${line.label}`,
    )
  if (m.summary.more) out.push(`- ${m.summary.more}`)
  if (m.summary.delivery) out.push(`Delivery: ${m.summary.delivery}`)
  out.push(`Total: ${m.summary.total ?? "To be confirmed"}`)
  if (m.primary) out.push("", `${m.primary.label}: ${m.primary.href}`)
  if (m.primary && m.receiptUrl && m.primary.href !== m.receiptUrl)
    out.push(`View receipt: ${m.receiptUrl}`)
  out.push("", m.contact, "", `Sent for ${m.businessName} by EwaTrade.`)
  return out.join("\n")
}

export function storefrontCustomerEmailSubject(
  input: StorefrontCustomerEmailInput,
) {
  const business = cleanInline(input.business.name)
  const core = getCopy(input).subject
  return (
    business && !core.startsWith(business) ? `${core} · ${business}` : core
  ).slice(0, 200)
}

export function renderStorefrontCustomerEmail(
  input: StorefrontCustomerEmailInput,
): StorefrontCustomerEmailContent {
  const model = buildModel(input)
  return {
    subject: storefrontCustomerEmailSubject(input),
    html: renderEmailMarkup(<StorefrontCustomerEmail input={input} />),
    text: renderText(model),
  }
}

export default StorefrontCustomerEmail
