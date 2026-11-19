import {
  type CapabilityId,
  capabilityForAction,
} from "@ewatrade/assistant/capabilities/manifest"
import type {
  Capability,
  CapabilityRole,
} from "@ewatrade/assistant/capabilities/types"
import {
  linkedCapabilityEnabled,
  telegramNativeCapability,
  telegramWebReviewDraftEnabled,
  whatsAppWebReviewDraftEnabled,
} from "@ewatrade/assistant/channels/policy"
import type { GeneralActionName } from "@ewatrade/assistant/general/contracts"
import {
  ASSISTANT_CLIENT_SCHEMA,
  ASSISTANT_CLIENT_SCHEMA_HEADER,
} from "@ewatrade/assistant/general/snapshot"
import { canOperatePos, normalizeRole } from "@ewatrade/auth/roles"
import {
  canStaffAccessStore,
  canStaffPerform,
} from "@ewatrade/auth/store-access"
import type { AssistantScope } from "@ewatrade/db/assistant"
import { isConnectedBankingEnabledForTenant } from "@ewatrade/db/connected-banking-launch-gate"
import { TRPCError } from "@trpc/server"
import { assertFinanceAccess } from "../trpc/finance-procedure"
import type { TRPCContext } from "../trpc/init"
import {
  assertCanManageCatalog,
  assertCanReadCatalog,
} from "../trpc/routers/catalog"
import { assertCanUseCustomers } from "../trpc/routers/customers"
import { assertCanManageInventory } from "../trpc/routers/inventory"
import { assertCanAmendOrders } from "../trpc/routers/order-amendments"
import {
  assertCanManageSalesOperations,
  assertCanOperateOrders,
} from "../trpc/routers/orders"
import { assertServiceManager } from "../trpc/routers/service-permissions"
import { assertServiceOperator } from "../trpc/routers/service-permissions"
import { staffProcedureAction } from "../utils/staff-procedure-policy"
import { isLinkedAssistantIdentity } from "./channel-principal"
import { generalCapabilityEnabled } from "./general-rollout"
export type GeneralContext = TRPCContext & {
  session: NonNullable<TRPCContext["session"]>
  tenantContext: NonNullable<TRPCContext["tenantContext"]>
}
type GeneralScopeContext = Pick<GeneralContext, "session" | "tenantContext"> &
  Partial<Pick<GeneralContext, "requestHeaders">>

/**
 * Capabilities whose drafts or answers an installed mobile app can only parse
 * from this saved-chat shape on (`x-assistant-schema`, see the snapshot module).
 */
const mobileSchemaCapabilities: Readonly<Record<string, number>> = {
  "finance.money_account.create": 20261118,
  "finance.payment_out.record_simple": 20261118,
  "finance.money_account_transactions.read": 20261118,
}
/** An installed mobile app older than the given saved-chat shape (never a channel or the dashboard). */
export function legacyMobileClient(
  ctx: Pick<GeneralContext, "session"> &
    Partial<Pick<GeneralContext, "requestHeaders">>,
  schema = ASSISTANT_CLIENT_SCHEMA,
) {
  const headers = ctx.requestHeaders
  return Boolean(
    headers &&
      !isLinkedAssistantIdentity(ctx.session) &&
      headers.get("x-trpc-source") === "mobile" &&
      headers.get("x-assistant-client") !== "dashboard" &&
      !(
        Number(headers.get(ASSISTANT_CLIENT_SCHEMA_HEADER) ?? 0) >=
        Number(schema)
      ),
  )
}

/** Client compatibility only; this never grants domain or role authority. */
export function supportsGeneralCapability(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  if (
    isLinkedAssistantIdentity(ctx.session) &&
    ctx.session.channel === "telegram"
  )
    return telegramNativeCapability(capability)
  const client = isLinkedAssistantIdentity(ctx.session)
    ? "whatsapp"
    : ctx.requestHeaders?.get("x-assistant-client") === "dashboard"
      ? "dashboard"
      : "mobile"
  const schema = mobileSchemaCapabilities[capability.id]
  if (client === "mobile" && schema && legacyMobileClient(ctx, String(schema)))
    return false
  return capability.clients.includes(client)
}
type TenantContext = GeneralContext["tenantContext"]
export function requireGeneralScope(
  ctx: GeneralScopeContext,
): AssistantScope & { dataClassification: "LIVE" | "QA" } {
  if (
    isLinkedAssistantIdentity(ctx.session) &&
    ctx.session.purpose !== "GENERAL"
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Choose a business assistant conversation.",
    })
  if (
    !process.env.ASSISTANT_APPROVAL_SIGNING_KEY ||
    process.env.ASSISTANT_APPROVAL_SIGNING_KEY.length < 32
  )
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "The assistant is not available.",
    })
  const tenant = ctx.tenantContext
  const role = normalizeRole(tenant.membership.role)
  const store = tenant.activeStore
  if (
    !role ||
    !canOperatePos(role) ||
    tenant.staffAccess?.status !== "ACTIVE" ||
    !store ||
    (tenant.staffAccess?.mode === "SCOPED" &&
      !canStaffAccessStore(tenant.staffAccess, store.id))
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Choose an accessible Store to use the assistant.",
    })
  return {
    tenantId: tenant.tenant.id,
    storeId: store.id,
    userId: ctx.session.user.id,
    dataClassification: tenant.tenant.dataClassification,
  }
}

/**
 * The same assertions the capability's router procedures apply. Writes call
 * transaction commands directly, so these must stay in step with the routers.
 */
const domainAccess: Record<CapabilityId, (tenant: TenantContext) => void> = {
  "finance.connected_payout.draft": ({ tenant }) => {
    if (
      tenant.dataClassification !== "LIVE" ||
      !isConnectedBankingEnabledForTenant(tenant.id)
    )
      throw new TRPCError({ code: "FORBIDDEN" })
  },
  "sales.payment_links.read": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.payment_links.create": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "storefront.design.read": assertStorefrontDesignAccess,
  "storefront.design.generate": assertStorefrontDesignAccess,
  "storefront.design.accept": assertStorefrontDesignAccess,
  "sales.items.report": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.collections.report": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "customers.debt.report": (tenant) => assertFinanceAccess(tenant),
  "inventory.stock.report": (tenant) => assertCanManageInventory(tenant),
  "finance.supplier_aging.report": (tenant) => assertFinanceAccess(tenant),
  "finance.posted_profit.report": (tenant) => assertFinanceAccess(tenant),
  "finance.cash_count.record": (tenant) => assertFinanceAccess(tenant),
  "finance.cash_accounts.read": (tenant) => assertFinanceAccess(tenant),
  "finance.cash_counts.read": (tenant) => assertFinanceAccess(tenant),
  "finance.cash_count.read": (tenant) => assertFinanceAccess(tenant),
  "finance.day_close.read": (tenant) => assertFinanceAccess(tenant),

  "staff.invitation.manage": assertStaffInvitationAccess,
  "staff.access.change": assertStaffInvitationAccess,
  "staff.access.review": assertStaffInvitationAccess,
  "staff.access.receipt.read": assertStaffInvitationAccess,
  "staff.status.change": assertStaffInvitationAccess,
  "staff.status.review": assertStaffInvitationAccess,
  "staff.status.receipt.read": assertStaffInvitationAccess,
  "staff.removal.unaccepted": assertStaffInvitationAccess,
  "staff.removal.review": assertStaffInvitationAccess,
  "staff.invitations.read": assertStaffInvitationAccess,
  "staff.invitation.command.read": assertStaffInvitationAccess,
  "staff.invitation.review": (tenant) => {
    if (!["OWNER", "ADMIN"].includes(tenant.membership.role))
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Owner/Admin access is required for staff invitations.",
      })
  },
  "staff.history.read": (tenant) => {
    if (!["OWNER", "ADMIN"].includes(tenant.membership.role))
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Owner/Admin access is required for staff history.",
      })
  },
  "staff.directory.read": (tenant) =>
    assertCanManageSalesOperations(tenant.membership.role),
  "staff.activity.read": (tenant) =>
    assertCanManageSalesOperations(tenant.membership.role),
  "settings.store.read": (tenant) =>
    assertCanManageSalesOperations(tenant.membership.role),
  // Settings procedures allow Owners and Admins; each section adds its plan.
  "settings.store.change": (tenant) => {
    const role = normalizeRole(tenant.membership.role)
    if (role !== "OWNER" && role !== "ADMIN")
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Only Owners and Admins can change Store settings.",
      })
  },
  "staff.member.read": (tenant) =>
    assertCanManageSalesOperations(tenant.membership.role),
  "finance.supplier.allocation.release": (tenant) =>
    assertFinanceAccess(tenant),
  "finance.bills.read": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.recognize": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.record": (tenant) => assertFinanceAccess(tenant),
  "finance.shipment.create": (tenant) => assertFinanceAccess(tenant),
  "finance.shipment.receive": (tenant) => assertFinanceAccess(tenant),
  "finance.shipment.cost": (tenant) => assertFinanceAccess(tenant),
  "finance.shipments.read": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.register": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier.advance": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier.advance.allocate": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.pay": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier.create": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase_registrations.read": (tenant) =>
    assertFinanceAccess(tenant),
  "finance.purchase_recognition.read": (tenant) => assertFinanceAccess(tenant),
  "finance.purchases.read": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.read": (tenant) => assertFinanceAccess(tenant),
  "finance.suppliers.read": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier_statement.read": (tenant) => assertFinanceAccess(tenant),
  "finance.bill.read": (tenant) => assertFinanceAccess(tenant),
  "finance.expense_categories.read": (tenant) => assertFinanceAccess(tenant),
  "finance.money_account_balances.read": (tenant) =>
    assertFinanceAccess(tenant),
  "finance.money_accounts.read": (tenant) => assertFinanceAccess(tenant),
  "finance.money_account_transactions.read": (tenant) =>
    assertFinanceAccess(tenant),
  "customers.account.read": (tenant) => assertFinanceAccess(tenant),
  "customers.sources.read": (tenant) => assertFinanceAccess(tenant),
  "customers.statement.read": (tenant) => assertFinanceAccess(tenant),
  "finance.expense.void": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.fact.reverse": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier.opening": (tenant) => assertFinanceAccess(tenant),
  "finance.supplier.entry.reverse": (tenant) => assertFinanceAccess(tenant),
  "finance.purchase.payment.reverse": (tenant) => assertFinanceAccess(tenant),
  "finance.bill_payment.reverse": (tenant) => assertFinanceAccess(tenant),
  "finance.bill.pay": (tenant) => assertFinanceAccess(tenant),
  "finance.expense.record": (tenant) => assertFinanceAccess(tenant),
  "finance.expense.record_simple": (tenant) => assertFinanceAccess(tenant),
  "finance.money_in.record_simple": (tenant) => assertFinanceAccess(tenant),
  "finance.money_account.create": (tenant) => assertFinanceAccess(tenant),
  "finance.payment_out.record_simple": (tenant) => assertFinanceAccess(tenant),
  "finance.transfer.record_simple": (tenant) => assertFinanceAccess(tenant),
  "finance.money_movement.record": (tenant) => assertFinanceAccess(tenant),
  "customers.entry.read": (tenant) => assertFinanceAccess(tenant),
  "customers.allocation_history.read": (tenant) => assertFinanceAccess(tenant),
  "customers.credit.apply": (tenant) => assertFinanceAccess(tenant),
  "customers.allocation.release": (tenant) => assertFinanceAccess(tenant),
  "customers.receipt.record": (tenant) => assertFinanceAccess(tenant),
  "customers.credit.refund": (tenant) => assertFinanceAccess(tenant),
  "sales.product.return": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.products.fulfill": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.product.fulfill": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.service.authorize": (tenant) =>
    assertCanManageSalesOperations(tenant.membership.role),
  "sales.service.fulfill": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.order.cancel": (tenant) =>
    assertCanAmendOrders(tenant.membership.role),
  "sales.order.metadata.update": (tenant) =>
    assertCanAmendOrders(tenant.membership.role),
  "sales.order.replace": (tenant) =>
    assertCanAmendOrders(tenant.membership.role),
  "sales.order.attachment.add": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "returnables.read": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "returnables.movement.record": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "search.records": () => {},
  "catalog.history.read": (tenant) =>
    assertCanReadCatalog(tenant.membership.role),
  "catalog.categories.attributes": (tenant) =>
    assertCanReadCatalog(tenant.membership.role),
  "catalog.categories.suggest": (tenant) =>
    assertCanReadCatalog(tenant.membership.role),
  "sales.order.prepare": (tenant) => {
    assertCanOperateOrders(tenant.membership.role)
    assertCanReadCatalog(tenant.membership.role)
    assertCanUseCustomers(tenant.membership.role)
  },
  "catalog.page": (tenant) => assertCanReadCatalog(tenant.membership.role),
  "services.job.prepare": (tenant) => {
    assertServiceManager(tenant.membership.role)
    assertCanReadCatalog(tenant.membership.role)
    assertCanUseCustomers(tenant.membership.role)
  },
  "catalog.count": (tenant) => assertCanReadCatalog(tenant.membership.role),
  "customers.page": (tenant) => assertCanUseCustomers(tenant.membership.role),
  "customers.count": (tenant) => assertCanUseCustomers(tenant.membership.role),
  "stores.count": () => {},
  "sales.order_contacts.count": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "catalog.item.read": (tenant) => assertCanReadCatalog(tenant.membership.role),
  "inventory.closeout.create": (tenant) => assertCanManageInventory(tenant),
  "inventory.closeout.finalize": (tenant) => assertCanManageInventory(tenant),
  "inventory.closeout.list": (tenant) => assertCanManageInventory(tenant),
  "inventory.closeout.read": (tenant) => assertCanManageInventory(tenant),
  "inventory.count.read": (tenant) => assertCanManageInventory(tenant),
  "inventory.count.create": (tenant) => assertCanManageInventory(tenant),
  "inventory.count.finalize": (tenant) => assertCanManageInventory(tenant),
  "inventory.operations.history": (tenant) => assertCanManageInventory(tenant),
  "inventory.operations.read": (tenant) => assertCanManageInventory(tenant),
  "inventory.transfer.list": (tenant) => assertCanManageInventory(tenant),
  "inventory.transfer.read": (tenant) => assertCanManageInventory(tenant),
  "inventory.transfer.dispatch": (tenant) => assertCanManageInventory(tenant),
  "inventory.transfer.receive": (tenant) => assertCanManageInventory(tenant),
  "inventory.transfer.cancel": (tenant) => assertCanManageInventory(tenant),
  "inventory.custody.move": (tenant) => assertCanManageInventory(tenant),
  "inventory.package.transform": (tenant) => assertCanManageInventory(tenant),
  "inventory.stock.adjust": (tenant) => assertCanManageInventory(tenant),
  "inventory.stock.correct": (tenant) => assertCanManageInventory(tenant),
  "inventory.stock.receive": (tenant) => assertCanManageInventory(tenant),
  "inventory.offering_stock.read": () => {},
  "inventory.totals.read": () => {},
  "inventory.balances.read": () => {},
  "inventory.low_stock.read": () => {},
  "sales.orders.lookup": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.orders.summary": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.orders.read": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.summary.read": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.order.read": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "services.intake.options.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.intake.create": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.rework": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.handoff": (tenant) =>
    assertServiceOperator(tenant.membership.role),
  "services.work.assign": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.reschedule": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.transition": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.note": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.exception": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.context.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.review": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.work.original.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.queue.read": (tenant) =>
    assertServiceOperator(tenant.membership.role),
  // Manual messages also refuse scoped Managers in the canonical command.
  "services.message.share": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.messages.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.requests.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.request.original.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.message.context.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  "services.message.original.read": (tenant) =>
    assertServiceManager(tenant.membership.role),
  // Quote reads/decisions enforce native active Store/team and selected approver rules in the DB.
  "services.quote_approval.read": () => {},
  "services.quote_approvals.read": () => {},
  "services.quote.approve": () => {},
  "services.quote.reject": () => {},
  "services.quote.review": () => {},
  "services.booking.read": (tenant) =>
    assertServiceOperator(tenant.membership.role),
  "customers.receivables.read": (tenant) => assertFinanceAccess(tenant),
  "customers.accounts.read": (tenant) => assertFinanceAccess(tenant),
  "customers.read": (tenant) => assertCanUseCustomers(tenant.membership.role),
  "customers.update": (tenant) => assertCanUseCustomers(tenant.membership.role),
  "customers.create": (tenant) => assertCanUseCustomers(tenant.membership.role),
  "catalog.product.create": (tenant) => assertCanManageCatalog(tenant),
  "catalog.units.draft": (tenant) => assertCanManageCatalog(tenant),
  "catalog.units.publish": (tenant) => assertCanManageCatalog(tenant),
  "catalog.availability.update": (tenant) => assertCanManageCatalog(tenant),
  "catalog.archive": (tenant) => assertCanManageCatalog(tenant),
  "catalog.price.update": (tenant) => assertCanManageCatalog(tenant),
  "catalog.details.update": (tenant) => assertCanManageCatalog(tenant),
  "catalog.identifiers.update": (tenant) => assertCanManageCatalog(tenant),
  "sales.order.record_simple": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.order.create": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
  "sales.payment.record": (tenant) =>
    assertCanOperateOrders(tenant.membership.role),
}

function assertStorefrontDesignAccess(tenant: TenantContext) {
  if (!["OWNER", "ADMIN"].includes(tenant.membership.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only Owners and Admins can manage storefront designs.",
    })
}

function assertStaffInvitationAccess(tenant: TenantContext) {
  if (!["OWNER", "ADMIN"].includes(tenant.membership.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Owner/Admin access is required for staff invitations.",
    })
}

/** Scoped staff may use a capability only where every procedure grants it. */
function staffGranted(
  tenant: TenantContext,
  capability: Capability,
  storeId: string,
) {
  const access = tenant.staffAccess
  if (
    !access ||
    access.mode !== "SCOPED" ||
    ["OWNER", "ADMIN"].includes(access.businessRole)
  )
    return true
  const type = capability.mode === "read" ? "query" : "mutation"
  return capability.procedures.every((path) => {
    const action = staffProcedureAction(path, type)
    return action === "read"
      ? canStaffAccessStore(access, storeId)
      : action !== null && canStaffPerform(access, action, storeId)
  })
}

/**
 * Effective permission: assistant role ceiling, then the canonical domain
 * check and scoped Store grant. Chat never grants more than the forms.
 */
export function assertCapability(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  requireGeneralScope(ctx)
  if (
    !generalCapabilityEnabled(
      capability,
      isLinkedAssistantIdentity(ctx.session)
        ? (ctx.session.channel ?? "whatsapp")
        : undefined,
    ) ||
    (isLinkedAssistantIdentity(ctx.session) &&
      !linkedCapabilityEnabled(capability, ctx.session.channel))
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "The assistant can't do this yet.",
    })
  return assertCapabilityAuthority(ctx, capability)
}
/**
 * Every check except rollout. A capability rolled back to `planned` still
 * returns its saved receipts and lets the owner cancel a leftover draft; it
 * never starts a new effect, which needs `assertCapability`.
 */
export function assertCapabilityAuthority(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  const scope = requireGeneralScope(ctx)
  if (!supportsGeneralCapability(ctx, capability))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Use the dashboard to review this action.",
    })
  return assertCapabilityDomainAuthority(ctx, capability, scope)
}

/** Destination navigation only. Never used by drafting, canonical callers or proposal decisions. */
export function assertGeneralActionHandoffAuthority(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  const scope = requireGeneralScope(ctx)
  if (
    !isLinkedAssistantIdentity(ctx.session) ||
    capability.mode !== "write" ||
    !generalCapabilityEnabled(capability) ||
    !capability.clients.includes("dashboard")
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This action is unavailable for app review.",
    })
  return assertCapabilityDomainAuthority(ctx, capability, scope)
}

/** Shared role ceiling, canonical domain/plan policy and exact scoped Store grant. */
function assertCapabilityDomainAuthority(
  ctx: GeneralScopeContext,
  capability: Capability,
  scope: ReturnType<typeof requireGeneralScope>,
) {
  const tenant = ctx.tenantContext
  if (capability.id === "sales.order.prepare") {
    if (isLinkedAssistantIdentity(ctx.session))
      return assertGeneralAction(ctx, "order_create")
    assertCanManageSalesOperations(tenant.membership.role)
  }
  const role = normalizeRole(tenant.membership.role)
  const roles =
    (isLinkedAssistantIdentity(ctx.session) && capability.whatsapp?.roles) ||
    capability.policy.roles
  if (!role || !roles.includes(role as CapabilityRole))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: ["CASHIER", "OPERATOR"].includes(role ?? "")
        ? "Sales reps can draft sales in the assistant. Ask an owner or manager for this action."
        : "Your role does not permit this action at this Store.",
    })
  let allowed = staffGranted(tenant, capability, scope.storeId)
  try {
    domainAccess[capability.id as CapabilityId](tenant)
  } catch {
    allowed = false
  }
  if (!allowed)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Your role does not permit this action at this Store.",
    })
  return scope
}
export function canUseCapability(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  try {
    assertCapability(ctx, capability)
    return true
  } catch {
    return false
  }
}

/** Draft-only web handoff. This never relaxes native channel execution policy. */
export function assertGeneralDraftAction(
  ctx: GeneralScopeContext,
  action: string,
) {
  const capability = capabilityForAction(action)
  if (!isLinkedAssistantIdentity(ctx.session))
    return assertCapability(ctx, capability)
  if (linkedCapabilityEnabled(capability, ctx.session.channel))
    return assertCapability(ctx, capability)
  const webReviewEnabled =
    ctx.session.channel === "telegram"
      ? telegramWebReviewDraftEnabled(capability)
      : whatsAppWebReviewDraftEnabled(capability)
  if (!ctx.session.inboxLease || !webReviewEnabled)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This action needs review in EwaTrade.",
    })
  // Existing app compatibility, rollout, role, plan and Store checks all apply.
  return assertGeneralActionHandoffAuthority(ctx, capability)
}

export function canDraftGeneralCapability(
  ctx: GeneralScopeContext,
  capability: Capability,
) {
  if (capability.mode !== "write") return false
  try {
    assertGeneralDraftAction(ctx, capability.action)
    return true
  } catch {
    return false
  }
}
export function assertGeneralAction(
  ctx: GeneralScopeContext,
  action: GeneralActionName,
): ReturnType<typeof requireGeneralScope> {
  return assertCapability(ctx, capabilityForAction(action))
}
export function assertGeneralActionAuthority(
  ctx: GeneralScopeContext,
  action: GeneralActionName,
) {
  return assertCapabilityAuthority(ctx, capabilityForAction(action))
}

/** Fixed canonical dependencies of the fully authorized composite sale, never standalone transport access. */
export function assertGeneralCompositeDependency(
  ctx: GeneralScopeContext,
  parent: "sale_record",
  dependency: "order_create" | "payment_record",
) {
  if (parent !== "sale_record")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Unsupported assistant composition.",
    })
  const scope = assertGeneralAction(ctx, "sale_record")
  if (dependency !== "order_create" && dependency !== "payment_record")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Unsupported sale dependency.",
    })
  const capability = capabilityForAction(dependency)
  if (!generalCapabilityEnabled(capability))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "The assistant can't do this yet.",
    })
  // The parent already checks the Store's orders.recordPayment permission.
  // Cashiers can record the receipt inside this sale's transaction.
  if (
    dependency === "payment_record" &&
    normalizeRole(ctx.tenantContext.membership.role) === "CASHIER"
  ) {
    assertCanOperateOrders(ctx.tenantContext.membership.role)
    return scope
  }
  return assertCapabilityAuthority(ctx, capability)
}

/** Same-Order initial receipt only. Never authorizes a standalone payment action. */
export function assertGeneralOrderInitialPayment(ctx: GeneralScopeContext) {
  const order = capabilityForAction("order_create")
  if (
    isLinkedAssistantIdentity(ctx.session) &&
    linkedCapabilityEnabled(order, ctx.session.channel)
  ) {
    // Current parent capability, domain, role, plan and exact Store grant.
    return assertGeneralAction(ctx, "order_create")
  }
  return assertGeneralAction(ctx, "payment_record")
}
