import {
  SHOP_GUEST_COOKIE,
  shopApi,
  shopGuestCookieOptions,
  shopWebError,
} from "@/lib/shop-web/server"
import { shoppingAppStoreLinks } from "@/lib/shopping-code-link"
import {
  playStoreUrlWithReferrer,
  shopHandoffClipboardText,
} from "@ewatrade/db/shopping"
import { currentEffectiveLegalPublication } from "@ewatrade/utils/legal-approval"
import { cookies } from "next/headers"
import { type NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

type Api = ReturnType<typeof shopApi>
type Input = Record<string, unknown>

/** Shopper calls that need the browser's guest (or account) session. */
const SIGNED_IN: Record<string, (api: Api, input: Input) => Promise<unknown>> =
  {
    follow: (api, input) =>
      api.shop.follow.mutate(input as never) as Promise<unknown>,
    "orders.lookup": (api, input) =>
      api.shop.orders.lookup.query(input as never),
    "orders.create": (api, input) =>
      api.shop.orders.create.mutate(input as never),
    "orders.command": (api, input) =>
      api.shop.orders.command.mutate(input as never),
    "orders.submit": (api, input) =>
      api.shop.orders.submit.mutate(input as never),
    "orders.reopen": (api, input) =>
      api.shop.orders.reopen.mutate(input as never),
    "orders.cancel": (api, input) =>
      api.shop.orders.cancel.mutate(input as never),
    "orders.list": (api, input) => api.shop.orders.list.query(input as never),
    "orders.detail": (api, input) =>
      api.shop.orders.detail.query(input as never),
    "secure.status": (api) => api.shopping.secure.status.query(),
    "secure.start": (api, input) =>
      api.shopping.secure.start.mutate(input as never),
    "secure.complete": (api, input) =>
      api.shopping.secure.complete.mutate(input as never),
  }

function sameOriginJson(request: NextRequest) {
  const origin = request.headers.get("origin")
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  try {
    return (
      Boolean(origin && new URL(origin).host === host) &&
      Boolean(
        request.headers.get("content-type")?.startsWith("application/json"),
      )
    )
  } catch {
    return false
  }
}

function fail(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status })
}

const AGE_BANDS = new Set(["AGE_13_TO_15", "AGE_16_TO_17", "ADULT"])

/**
 * One same-origin POST for the shop-code web pages: `{ op, input }`. Only the
 * listed operations pass; the API validates every input strictly.
 */
export async function POST(request: NextRequest) {
  if (!sameOriginJson(request)) return fail("FORBIDDEN", "Not allowed.", 403)
  let body: { op?: unknown; input?: unknown }
  try {
    body = await request.json()
  } catch {
    return fail("INVALID_INPUT", "Review the information provided.", 400)
  }
  const op = typeof body.op === "string" ? body.op : ""
  const input =
    body.input && typeof body.input === "object" ? (body.input as Input) : {}
  const jar = await cookies()
  const guestToken = jar.get(SHOP_GUEST_COOKIE)?.value ?? null

  try {
    if (op === "handoff.create") {
      const created = await shopApi({
        headers: request.headers,
      }).shop.handoff.create.mutate(input as never)
      const stores = shoppingAppStoreLinks()
      const shopUrl = `${request.nextUrl.origin}/s/${created.shop.token}`
      return NextResponse.json({
        data: {
          clipboardCode: created.clipboardCode,
          clipboardText: shopHandoffClipboardText(
            shopUrl,
            created.clipboardCode,
          ),
          iosUrl: stores.ios,
          androidUrl: stores.android
            ? playStoreUrlWithReferrer(stores.android, created.androidReferrer)
            : null,
        },
      })
    }

    if (op === "guest.start") {
      const token = typeof input.token === "string" ? input.token : ""
      if (guestToken) {
        // Already a shopper in this browser: just keep the shop.
        await shopApi({ headers: request.headers, guestToken })
          .shop.follow.mutate({ token, source: "WEB" })
          .catch(() => undefined)
        return NextResponse.json({ data: { started: false } })
      }
      const ageBand = String(input.ageBand ?? "")
      if (!AGE_BANDS.has(ageBand) || input.accepted !== true)
        return fail("AGE_REQUIRED", "Choose your age range to continue.", 400)
      const publication = currentEffectiveLegalPublication()
      const started = await shopApi({
        headers: request.headers,
      }).shop.guest.start.mutate({
        surface: "web",
        ageBand: ageBand as "ADULT",
        ...(publication
          ? {
              legalVersion: publication.version,
              acceptedTerms: true,
              acknowledgedPrivacyNotice: true,
            }
          : {}),
      })
      const expiresAt = new Date(started.expiresAt)
      jar.set(
        SHOP_GUEST_COOKIE,
        started.token,
        shopGuestCookieOptions(expiresAt),
      )
      if (token)
        await shopApi({
          headers: request.headers,
          guestToken: started.token,
        }).shop.follow.mutate({ token, source: "WEB" })
      return NextResponse.json({ data: { started: true } })
    }

    const call = SIGNED_IN[op]
    if (!call) return fail("NOT_FOUND", "Unknown action.", 404)
    if (!guestToken)
      return fail("SIGNED_OUT", "Start an order to continue.", 401)
    const data = await call(
      shopApi({ headers: request.headers, guestToken }),
      input,
    )
    return NextResponse.json({ data })
  } catch (error) {
    const mapped = shopWebError(error)
    if (mapped.code === "SIGNED_OUT") jar.delete(SHOP_GUEST_COOKIE)
    return fail(mapped.code, mapped.message, mapped.status)
  }
}
