import { describe, expect, test } from "bun:test"
import { createHmac } from "node:crypto"
import {
  verifyKudaWebhookCredentials,
  verifyMonnifyWebhookSignature,
} from "./webhooks"

// Sample secret, body and hash published in Monnify's webhook documentation.
const SAMPLE_SECRET = "91MUDL9N6U3BQRXBQ2PJ9M0PW4J22M1Y"
const SAMPLE_BODY = JSON.stringify({
  eventData: {
    product: { reference: "111222333", type: "OFFLINE_PAYMENT_AGENT" },
    transactionReference: "MNFY|76|20211117154810|000001",
    paymentReference: "0.01462001097368737",
    paidOn: "17/11/2021 3:48:10 PM",
    paymentDescription: "Mockaroo Jesse",
    metaData: {},
    destinationAccountInformation: {},
    paymentSourceInformation: {},
    amountPaid: 78000,
    totalPayable: 78000,
    offlineProductInformation: { code: "41470", type: "DYNAMIC" },
    cardDetails: {},
    paymentMethod: "CASH",
    currency: "NGN",
    settlementAmount: 77600,
    paymentStatus: "PAID",
    customer: {
      name: "Mockaroo Jesse",
      email: "111222333@ZZAMZ4WT4Y3E.monnify",
    },
  },
  eventType: "SUCCESSFUL_TRANSACTION",
})
const SAMPLE_HASH =
  "f04fb635e04d71648bd3cc7999003da6861483342c856d05ddfa9b2dafacb873b0de1d0f8f67405d0010b4348b721c49fa171d317972618debba6b638aedcd3c"

describe("Monnify webhook signature", () => {
  test("accepts Monnify's documented sample", () => {
    expect(
      verifyMonnifyWebhookSignature(SAMPLE_BODY, SAMPLE_HASH, SAMPLE_SECRET),
    ).toBe(true)
    expect(
      verifyMonnifyWebhookSignature(
        new TextEncoder().encode(SAMPLE_BODY),
        ` ${SAMPLE_HASH.toUpperCase()} `,
        SAMPLE_SECRET,
      ),
    ).toBe(true)
  })

  test("refuses a changed body, wrong secret, missing or malformed header", () => {
    expect(
      verifyMonnifyWebhookSignature(
        `${SAMPLE_BODY} `,
        SAMPLE_HASH,
        SAMPLE_SECRET,
      ),
    ).toBe(false)
    expect(
      verifyMonnifyWebhookSignature(SAMPLE_BODY, SAMPLE_HASH, "other-secret"),
    ).toBe(false)
    expect(
      verifyMonnifyWebhookSignature(SAMPLE_BODY, null, SAMPLE_SECRET),
    ).toBe(false)
    expect(
      verifyMonnifyWebhookSignature(SAMPLE_BODY, undefined, SAMPLE_SECRET),
    ).toBe(false)
    expect(verifyMonnifyWebhookSignature(SAMPLE_BODY, SAMPLE_HASH, "")).toBe(
      false,
    )
    expect(
      verifyMonnifyWebhookSignature(
        SAMPLE_BODY,
        `${SAMPLE_HASH.slice(0, -1)}z`,
        SAMPLE_SECRET,
      ),
    ).toBe(false)
  })

  test("refuses length mismatches without throwing", () => {
    expect(
      verifyMonnifyWebhookSignature(
        SAMPLE_BODY,
        SAMPLE_HASH.slice(0, 64),
        SAMPLE_SECRET,
      ),
    ).toBe(false)
    expect(
      verifyMonnifyWebhookSignature(
        SAMPLE_BODY,
        `${SAMPLE_HASH}00`,
        SAMPLE_SECRET,
      ),
    ).toBe(false)
    const sha256 = createHmac("sha256", SAMPLE_SECRET)
      .update(SAMPLE_BODY)
      .digest("hex")
    expect(
      verifyMonnifyWebhookSignature(SAMPLE_BODY, sha256, SAMPLE_SECRET),
    ).toBe(false)
  })
})

describe("Kuda webhook credentials", () => {
  const expected = { username: "ewatrade-hook", password: "s3cret-Pass!" }
  const encoded = Buffer.from(expected.password).toString("base64")

  test("accepts the configured username and Base64 password headers", () => {
    expect(
      verifyKudaWebhookCredentials(
        { username: "ewatrade-hook", password: encoded },
        expected,
      ),
    ).toBe(true)
  })

  test("refuses wrong, missing, plain-text or Basic-style credentials", () => {
    expect(
      verifyKudaWebhookCredentials(
        { username: "other", password: encoded },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        {
          username: "ewatrade-hook",
          password: Buffer.from("wrong").toString("base64"),
        },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        { username: "ewatrade-hook", password: expected.password },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        {
          username: "ewatrade-hook",
          password: Buffer.from(
            `${expected.username}:${expected.password}`,
          ).toString("base64"),
        },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        { username: null, password: encoded },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        { username: "ewatrade-hook", password: undefined },
        expected,
      ),
    ).toBe(false)
    expect(
      verifyKudaWebhookCredentials(
        { username: "", password: "" },
        { username: "", password: "" },
      ),
    ).toBe(false)
  })
})
