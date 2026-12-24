import { isQaAcceleratorClientMode } from "@ewatrade/utils/qa-accelerator"
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server"
import { createTRPCRouter } from "../init"
import { accountPrivacyRouter } from "./account-privacy"
import { activityRouter } from "./activity"
import { assistantRouter } from "./assistant"
import { authRouter } from "./auth"
import { businessAlertsRouter } from "./business-alerts"
import { businessBankingRouter } from "./business-banking"
import { businessLogoRouter } from "./business-logo"
import { businessNotificationsRouter } from "./business-notifications"
import { businessReportingRouter } from "./business-reporting"
import { catalogRouter } from "./catalog"
import { connectedBankingRouter } from "./connected-banking"
import { customerLedgerRouter } from "./customer-ledger"
import { customerMessagesRouter } from "./customer-messages"
import { customersRouter } from "./customers"
import { domainIntentRouter } from "./domain-intent"
import { domainSearchRouter } from "./domain-search"
import { domainsRouter } from "./domains"
import { financeRouter } from "./finance"
import { growthRouter } from "./growth"
import { growthIntentRouter } from "./growth-intent"
import { inventoryRouter } from "./inventory"
import { locationRouter } from "./location"
import { marketingPreferencesRouter } from "./marketing-preferences"
import { offlineRouter } from "./offline"
import { ordersRouter } from "./orders"
import { preordersRouter } from "./preorders"
import { prescriptionAccessRouter } from "./prescription-access"
import { prescriptionsRouter } from "./prescriptions"
import { productAssistantRouter } from "./product-assistant"
import { productReviewsRouter } from "./product-reviews"
import { qaAccessRouter, qaPhoneAccessRouter } from "./qa-access"
import { qaMaintenanceRouter } from "./qa-maintenance"
import { qaToolsRouter } from "./qa-tools"
import { retailOpsRouter } from "./retail-ops"
import { returnablesRouter } from "./returnables"
import { searchRouter } from "./search"
import { serviceAccessRouter } from "./service-access"
import { serviceAssistantBookingsRouter } from "./service-assistant-bookings"
import { serviceAssistantIntakeRouter } from "./service-assistant-intake"
import { serviceAssistantRequestsRouter } from "./service-assistant-requests"
import { serviceAssistantWorkRouter } from "./service-assistant-work"
import { serviceCommerceRouter } from "./service-commerce"
import { serviceCommunicationsRouter } from "./service-communications"
import { serviceReportingRouter } from "./service-reporting"
import { servicesRouter } from "./services"
import { setupAssistantRouter } from "./setup-assistant"
import { shopRouter } from "./shop"
import { shoppingRouter } from "./shopping"
import { storeSubscriptionsRouter } from "./store-subscriptions"
import { storefrontRouter } from "./storefront"
import { storefrontAnalyticsRouter } from "./storefront-analytics"
import { storefrontRequestsRouter } from "./storefront-requests"
import { storesRouter } from "./stores"
import { tenantRouter } from "./tenant"

const qaAccessRegistration: { qaAccess: typeof qaAccessRouter } =
  isQaAcceleratorClientMode(process.env.APP_ENV ?? process.env.NODE_ENV)
    ? { qaAccess: qaAccessRouter }
    : { qaAccess: qaPhoneAccessRouter as typeof qaAccessRouter }

export const appRouter = createTRPCRouter({
  assistantChannels: assistantChannelsRouter,
  activity: activityRouter,
  businessAlerts: businessAlertsRouter,
  businessNotifications: businessNotificationsRouter,
  businessReporting: businessReportingRouter,
  businessBanking: businessBankingRouter,
  connectedBanking: connectedBankingRouter,
  auth: authRouter,
  storeSubscriptions: storeSubscriptionsRouter,
  accountPrivacy: accountPrivacyRouter,
  catalog: catalogRouter,
  customers: customersRouter,
  returnables: returnablesRouter,
  customerMessages: customerMessagesRouter,
  inventory: inventoryRouter,
  location: locationRouter,
  finance: financeRouter,
  preorders: preordersRouter,
  growthIntent: growthIntentRouter,
  growth: growthRouter,
  marketingPreferences: marketingPreferencesRouter,
  customerLedger: customerLedgerRouter,
  domainIntent: domainIntentRouter,
  domainSearch: domainSearchRouter,
  domains: domainsRouter,
  orders: ordersRouter,
  prescriptions: prescriptionsRouter,
  prescriptionAccess: prescriptionAccessRouter,
  offline: offlineRouter,
  qaMaintenance: qaMaintenanceRouter,
  qaTools: qaToolsRouter,
  ...qaAccessRegistration,
  serviceAccess: serviceAccessRouter,
  storefrontRequests: storefrontRequestsRouter,
  serviceCommerce: serviceCommerceRouter,
  serviceCommunications: serviceCommunicationsRouter,
  services: servicesRouter,
  serviceAssistantBookings: serviceAssistantBookingsRouter,
  serviceAssistantIntake: serviceAssistantIntakeRouter,
  serviceAssistantRequests: serviceAssistantRequestsRouter,
  serviceAssistantWork: serviceAssistantWorkRouter,
  serviceReporting: serviceReportingRouter,
  retailOps: retailOpsRouter,
  search: searchRouter,
  setupAssistant: setupAssistantRouter,
  productAssistant: productAssistantRouter,
  assistant: assistantRouter,
  tenant: tenantRouter,
  businessLogo: businessLogoRouter,
  shop: shopRouter,
  shopping: shoppingRouter,
  stores: storesRouter,
  storefront: storefrontRouter,
  storefrontAnalytics: storefrontAnalyticsRouter,
  productReviews: productReviewsRouter,
})

export type AppRouter = typeof appRouter
export type RouterInputs = inferRouterInputs<AppRouter>
export type RouterOutputs = inferRouterOutputs<AppRouter>
import { assistantChannelsRouter } from "./assistant-channels"
