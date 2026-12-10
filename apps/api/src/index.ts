import "./shared-env"
import "./instrument"
import { createOfficePrivacyRoutes } from "./account-privacy/office-routes"
import { appUpdateDependencies } from "./app-update/context"
import { registerAppUpdateRoutes } from "./app-update/routes"
import { oversightRoutes } from "./oversight/routes"
import { createQaOfficeRoutes } from "./qa-office/routes"

import { auth } from "@ewatrade/auth"
import { prisma } from "@ewatrade/db"
import { isLegalSignupSessionBlocked } from "@ewatrade/db/legal-session-access"
import { isPrescriptionProductionLaunchApproved } from "@ewatrade/db/queries"
import { toPublicErrorEnvelope } from "@ewatrade/errors"
import { installLimitPressureHook } from "@ewatrade/growth/revenue/realtime-limit"
import { enqueueAssistantTelegramTurn } from "@ewatrade/jobs/assistant-telegram"
import { sendLifecycleEmail } from "@ewatrade/jobs/lifecycle"
import { trpcServer } from "@hono/trpc-server"
import { OpenAPIHono } from "@hono/zod-openapi"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { HTTPException } from "hono/http-exception"
import { secureHeaders } from "hono/secure-headers"
import { registerAssistantPrivateExportRoute } from "./account-privacy/assistant-export"
import { registerAccountPrivacyResendWebhook } from "./account-privacy/resend-webhook"
import { registerAssistantAttachmentRoutes } from "./assistant/attachment-upload"
import { registerAssistantChannelDeliveryRoute } from "./assistant/channel-delivery-route"
import { registerAssistantChannelTurnRoute } from "./assistant/channel-turn-route"
import { registerAssistantChatRoutes } from "./assistant/chat-route"
import { registerGeneralAssistantChatRoutes } from "./assistant/general-chat-route"
import {
  acceptAssistantTelegramUpdate,
  processAssistantTelegramDelivery,
  processAssistantTelegramTurn,
} from "./assistant/telegram-runtime"
import { registerVoiceGatewayRoutes } from "./assistant/voice-gateway"
import { registerConnectedKudaWebhook } from "./banking/connected-kuda-webhook"
import { registerConnectedOrderPaymentWebhook } from "./banking/connected-order-payment-webhook"
import { registerConnectedPaymentRecoveryRoute } from "./banking/connected-payment-recovery-route"
import { registerConnectedPayoutDispatchRoute } from "./banking/connected-payout-dispatch-route"
import { registerManualPaymentReceiptRoutes } from "./banking/manual-payment-receipts"
import { registerPaystackSubscriptionWebhook } from "./billing/paystack-subscription-webhook"
import { registerBillingProviderEventRoutes } from "./billing/provider-events"
import { registerStoreNotificationRoutes } from "./billing/store-notifications"
import { registerBusinessLogoRoutes } from "./business-logo/routes"
import {
  registerCatalogAiSuggestionPreviewRoutes,
  registerCatalogPhotoPreviewRoutes,
} from "./catalog/photo-preview"
import { registerCatalogPublicPhotoRoutes } from "./catalog/photo-public"
import { registerCatalogPhotoUploadRoutes } from "./catalog/photo-upload"
import { registerAssistantTelegramRoutes } from "./communications/telegram-routes"
import { registerWhatsAppEmbeddedSignupRoutes } from "./communications/whatsapp-embedded-signup"
import { registerWhatsAppWebhookRoutes } from "./communications/whatsapp-webhook"
import { readDomainOrders } from "./domains/oversight-orders"
import { registerDomainPaystackWebhook } from "./domains/paystack-webhook"
import { registerFinanceExpenseReceiptDeliveryRoutes } from "./finance/expense-receipt-delivery"
import {
  financeExpenseReceiptDeliveryStorage,
  prepareFinanceExpenseReceiptDelivery,
} from "./finance/expense-receipt-delivery-context"
import { registerFinanceExpenseReceiptUploadRoutes } from "./finance/expense-receipt-upload"
import { registerLifecycleRoutes } from "./growth/lifecycle-routes"
import { registerHealthRoutes } from "./health-routes"
import {
  apiRequestLabels,
  apiRequestMetrics,
} from "./observability/request-metrics"
import { captureApiError } from "./observability/sentry"
import { registerOrderAttachmentRoutes } from "./orders/order-attachment-routes"
import { registerPrescriptionMediaDeliveryRoutes } from "./prescriptions/media-delivery"
import { registerPrescriptionPaystackWebhook } from "./prescriptions/paystack-webhook"
import { isPrescriptionTrpcRoute } from "./prescriptions/trpc-launch-route"
import { registerSelfServiceStoreDetectionRoutes } from "./self-service/store-detection"
import { registerStoreConversationAttachmentRoutes } from "./service-commerce/conversation-attachments-routes"
import { registerServiceCommerceMediaDeliveryRoutes } from "./service-commerce/media-delivery"
import { registerServiceCommerceMediaUploadRoutes } from "./service-commerce/media-upload"
import { registerServiceEvidencePhotoRoutes } from "./service-commerce/service-evidence-photo-routes"
import { registerShoppingPhotoRoutes } from "./shopping/photo-routes"
import { registerStaffInvitationResendWebhook } from "./staff/resend-webhook"
import { createTRPCContext } from "./trpc/init"
import { appRouter } from "./trpc/routers/_app"
import {
  isStreamingPerformanceResponse,
  performanceTracingMiddleware,
} from "./utils/performance-trace-response"
import { getRequestTrace } from "./utils/request-trace"

const allowedOrigins =
  process.env.ALLOWED_API_ORIGINS?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean) ?? []

// Lifecycle P08: limit writes record the nudge in their own transaction and
// send its email shortly after commit. Inert unless GROWTH_LIFECYCLE_ENABLED=true.
installLimitPressureHook(process.env, {
  sendEmail: (id) => sendLifecycleEmail(id),
})

const app = new OpenAPIHono()
const requestLabels = apiRequestLabels(appRouter._def.procedures)

app.use(
  "*",
  performanceTracingMiddleware(
    () => process.env.PERFORMANCE_TRACE === "true",
    (trace, completion, status, requestId) => {
      console.info(
        "[performance]",
        JSON.stringify({ ...trace, completion, status, requestId }),
      )
    },
  ),
)

app.use(secureHeaders({ crossOriginResourcePolicy: "cross-origin" }))

app.use("*", async (c, next) => {
  const { requestId } = getRequestTrace(c.req)
  c.header("X-Request-Id", requestId)
  await next()
})

app.use(
  "*",
  cors({
    origin:
      allowedOrigins.length > 0
        ? allowedOrigins
        : [
            "http://ewatrade-pos.localhost",
            "http://ewatrade-dashboard.localhost",
            "http://localhost:3093",
            "http://127.0.0.1:3093",
            "http://localhost:3094",
            "http://127.0.0.1:3094",
          ],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowHeaders: [
      "Authorization",
      "Content-Type",
      "User-Agent",
      "accept-language",
      "cf-ray",
      "trpc-accept",
      "x-ewatrade-preview-qa-code",
      "x-force-primary",
      "x-internal-key",
      "x-request-id",
      "x-store-conversation-credential",
      "x-store-conversation-installation",
      "x-tenant-slug",
      "x-trpc-source",
    ],
    exposeHeaders: [
      "Content-Length",
      "Content-Type",
      "Cache-Control",
      "Cross-Origin-Resource-Policy",
      "Server-Timing",
      "X-Request-Id",
    ],
    credentials: true,
    maxAge: 86400,
  }),
)

app.route("/api/oversight/v1", oversightRoutes)
app.route(
  "/api/office/privacy",
  createOfficePrivacyRoutes(() => prisma),
)
app.route(
  "/api/office/qa",
  createQaOfficeRoutes(() => prisma),
)

const debugPerf = process.env.DEBUG_PERF === "true"

app.use("/api/trpc/*", async (c, next) => {
  if (
    !isPrescriptionProductionLaunchApproved() &&
    isPrescriptionTrpcRoute(c.req.path)
  ) {
    c.header("Cache-Control", "no-store")
    return c.json({ error: "Pharmacy Commerce is unavailable." }, 404)
  }
  await next()
})

app.use("/api/trpc/*", async (c, next) => {
  const start = performance.now()
  await next()

  const duration = performance.now() - start
  const procedures = c.req.path
    .replace("/api/trpc/", "")
    .split(",")
    .filter(Boolean)

  if (
    procedures.includes("search.global") ||
    procedures.some(
      (path) =>
        path.startsWith("customerMessages.") ||
        path.startsWith("connectedBanking.") ||
        path.startsWith("storefront."),
    )
  ) {
    c.header("Cache-Control", "private, no-store")
  }
  if (procedures.some((path) => path.startsWith("storefront.")))
    c.header("X-Robots-Tag", "noindex, nofollow")

  const procedureLabels = requestLabels.batch(c.req.path).procedures
  c.header(
    "Server-Timing",
    `${isStreamingPerformanceResponse(c.res) ? "responseSetup" : "total"};dur=${duration.toFixed(1)},procedures;desc="${procedureLabels.join(",")}"`,
  )

  if (debugPerf) {
    const { requestId } = getRequestTrace(c.req)

    console.info("[perf:trpc]", {
      ...(isStreamingPerformanceResponse(c.res)
        ? { responseSetupMs: Number(duration.toFixed(2)) }
        : { totalMs: Number(duration.toFixed(2)) }),
      procedureCount: procedures.length,
      procedures: procedureLabels,
      status: c.res.status,
      requestId,
    })
  }
})

app.get("/favicon.ico", (c) => c.body(null, 204))
app.get("/robots.txt", (c) => c.body(null, 204))

registerHealthRoutes(app, { countAccounts: () => prisma.account.count({}) })

registerAppUpdateRoutes(app, appUpdateDependencies)
registerBillingProviderEventRoutes(app)
registerAccountPrivacyResendWebhook(app)
registerStaffInvitationResendWebhook(app)
registerLifecycleRoutes(app)
registerStoreNotificationRoutes(app)
registerPaystackSubscriptionWebhook(app)
registerCatalogPhotoUploadRoutes(app)
registerCatalogPhotoPreviewRoutes(app)
registerCatalogAiSuggestionPreviewRoutes(app)
registerCatalogPublicPhotoRoutes(app)
registerBusinessLogoRoutes(app)
registerFinanceExpenseReceiptUploadRoutes(app)
registerFinanceExpenseReceiptDeliveryRoutes(app, {
  prepare: prepareFinanceExpenseReceiptDelivery,
  storage: financeExpenseReceiptDeliveryStorage,
  secret: () => process.env.RECEIPT_DOWNLOAD_SECRET,
})
registerDomainPaystackWebhook(app)
app.get("/api/oversight/domain-orders", (c) => readDomainOrders(c.req.raw))
registerManualPaymentReceiptRoutes(app)
registerSelfServiceStoreDetectionRoutes(app)
registerAssistantChatRoutes(app)
registerAssistantAttachmentRoutes(app)
registerAssistantPrivateExportRoute(app)
registerOrderAttachmentRoutes(app)
registerServiceEvidencePhotoRoutes(app)
registerShoppingPhotoRoutes(app)
registerVoiceGatewayRoutes(app)
registerGeneralAssistantChatRoutes(app)
registerAssistantChannelTurnRoute(app)
registerAssistantChannelDeliveryRoute(app)
registerConnectedPayoutDispatchRoute(app)
registerConnectedOrderPaymentWebhook(app)
registerConnectedPaymentRecoveryRoute(app)
registerConnectedKudaWebhook(app)
registerAssistantTelegramRoutes(app, {
  accept: acceptAssistantTelegramUpdate,
  enqueueTurn: enqueueAssistantTelegramTurn,
  processTurn: processAssistantTelegramTurn,
  processDelivery: processAssistantTelegramDelivery,
})
registerPrescriptionMediaDeliveryRoutes(app)
registerServiceCommerceMediaDeliveryRoutes(app)
registerServiceCommerceMediaUploadRoutes(app)
registerStoreConversationAttachmentRoutes(app)
registerPrescriptionPaystackWebhook(app)
registerWhatsAppWebhookRoutes(app)
registerWhatsAppEmbeddedSignupRoutes(app)

// Account creation must pass a surface that records the exact legal version.
app.use("/api/auth/sign-up/*", async (c, next) => {
  if (
    process.env.APP_ENV === "production" ||
    process.env.NODE_ENV === "production"
  ) {
    c.header("Cache-Control", "no-store")
    return c.json({ error: "Account creation is unavailable here." }, 404)
  }
  await next()
})

app.use("/api/auth/*", async (c, next) => {
  const path = new URL(c.req.url).pathname
  if (path.startsWith("/api/auth/sign-in/") || path === "/api/auth/sign-out") {
    await next()
    return
  }
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (
    session?.user?.id &&
    (await isLegalSignupSessionBlocked(prisma, session.user.id))
  ) {
    c.header("Cache-Control", "no-store")
    return c.json({ error: "Account setup is incomplete." }, 403)
  }
  await next()
})

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw))

app.use(
  "/api/trpc/*",
  trpcServer({
    router: appRouter,
    createContext: createTRPCContext,
    endpoint: "/api/trpc",
    allowMethodOverride: true,
    onError: ({ ctx, error, path }) => {
      const procedure = requestLabels.procedure(path)
      captureApiError(error, {
        operation: `trpc.${procedure}`,
        requestId: ctx?.requestId,
      })
      console.error("[tRPC]", {
        path: procedure,
        code: error.code,
        requestId: ctx?.requestId,
      })
    },
  }),
)

app.onError((err, c) => {
  const { requestId } = getRequestTrace(c.req)
  if (err instanceof HTTPException) {
    const envelope = toPublicErrorEnvelope(err, requestId)
    return c.json(envelope, err.status)
  }

  captureApiError(err, {
    operation: "http.unhandled",
    requestId,
  })
  console.error("[Hono] unhandled request failure", {
    method: c.req.method,
    requestId,
    status: 500,
  })

  return c.json(toPublicErrorEnvelope(err, requestId), 500)
})

export { app }

// Vercel detects a direct Hono entrypoint. Sample only standalone traffic;
// Marketing's embedded handler uses the inner app.
const vercelApp = new Hono()
vercelApp.use("*", apiRequestMetrics(requestLabels))
vercelApp.route("/", app)
export default vercelApp
