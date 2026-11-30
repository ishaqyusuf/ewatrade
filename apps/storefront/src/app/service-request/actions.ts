"use server"

import { isPublicServiceUnavailable } from "@/lib/public-service-errors"
import {
  customerSessionToken,
  merchantAlertAdapter,
  receiptSecret,
  requestHost,
} from "@/lib/storefront-commerce"
import { storefrontRequestResult } from "@/lib/storefront-request-result"
import { prisma } from "@ewatrade/db"
import {
  StoreConversationError,
  StorefrontOrderError,
  dispatchStorefrontMerchantAlerts,
  getStorefrontCustomerSession,
  submitStorefrontServiceRequestWithReceipt,
} from "@ewatrade/db/queries"
import { storefrontServiceRequestSchema } from "@ewatrade/service-commerce"
import { after } from "next/server"

export type StorefrontRequestReceipt = Awaited<
  ReturnType<typeof submitStorefrontServiceRequestWithReceipt>
> & { receiptPath: string }
export type StorefrontRequestState =
  | { kind: "idle"; message?: never; fields?: never }
  | { kind: "error"; message: string; fields?: Record<string, string> }
  | { kind: "received"; receipt: StorefrontRequestReceipt }

export async function sendStorefrontServiceRequest(
  _previous: StorefrontRequestState,
  data: FormData,
): Promise<StorefrontRequestState> {
  const input = Object.fromEntries(
    [
      "clientRequestId",
      "formId",
      "itemId",
      "offeringId",
      "quantity",
      "customerName",
      "customerPhone",
      "details",
    ].map((key) => [
      key,
      typeof data.get(key) === "string" ? data.get(key) : "",
    ]),
  )
  let lines: unknown
  const rawLines = data.get("lines")
  if (typeof rawLines === "string" && rawLines) {
    if (rawLines.length > 8192)
      return {
        kind: "error",
        message: "Too many service options. Remove options and try again.",
      }
    try {
      lines = JSON.parse(rawLines)
    } catch {
      return {
        kind: "error",
        message: "Check your selected service options and try again.",
      }
    }
  }
  const parsed = storefrontServiceRequestSchema.safeParse({
    ...input,
    ...(lines !== undefined ? { lines } : {}),
  })
  if (!parsed.success)
    return {
      kind: "error",
      message: "Check the details below and try again.",
      fields: Object.fromEntries(
        parsed.error.issues.map((issue) => [
          String(issue.path[0]),
          issue.message,
        ]),
      ),
    }
  // Same path as the built-in service form: the request gets a Website
  // requests context, a merchant alert and a customer receipt link.
  return storefrontRequestResult(
    async (): Promise<StorefrontRequestReceipt> => {
      const host = await requestHost()
      const current = await getStorefrontCustomerSession(prisma, {
        host,
        token: await customerSessionToken(),
      })
      const receipt = await submitStorefrontServiceRequestWithReceipt(
        prisma,
        { request: parsed.data, extras: {} },
        {
          host,
          receiptSecret: receiptSecret(),
          customerId: current?.customer.id ?? null,
        },
      )
      after(async () => {
        try {
          await dispatchStorefrontMerchantAlerts(prisma, {
            adapter: merchantAlertAdapter(),
            limit: 20,
          })
        } catch (error) {
          console.error("storefront merchant alert dispatch failed", error)
        }
      })
      return { ...receipt, receiptPath: `/receipt/${receipt.receiptToken}` }
    },
    (error) =>
      isPublicServiceUnavailable(error) ||
      error instanceof StoreConversationError ||
      (error instanceof StorefrontOrderError && error.code === "UNAVAILABLE"),
  )
}
