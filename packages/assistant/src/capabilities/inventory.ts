import type { CoverageOwner, ProcedureRule } from "./types"

/**
 * Classification of every merchant tRPC procedure that is not a capability.
 * Keys are `router.procedure` paths; a trailing or inner `*` matches any
 * characters. Exact paths win, then the longest matching pattern. Tickets refer
 * to `.brain/plans/2026-10-09-assistant-business-operations.md`.
 */
export const procedureRules: Record<string, ProcedureRule> = {}

function planned(owner: CoverageOwner, ticket: string, paths: string[]) {
  for (const path of paths)
    procedureRules[path] = { owner, status: "planned", ticket }
}
function formOnly(owner: CoverageOwner, reason: string, paths: string[]) {
  for (const path of paths)
    procedureRules[path] = { owner, status: "form_only", reason }
}
function excluded(owner: CoverageOwner, reason: string, paths: string[]) {
  for (const path of paths)
    procedureRules[path] = { owner, status: "excluded", reason }
}

formOnly(
  "platform",
  "Domain ownership, registrant details and checkout require the business owner to review the domain form.",
  [
    "domainIntent.claimForCurrentBusiness",
    "domainIntent.close",
    "domainIntent.current",
    "domainIntent.saveRegistrant",
    "domainIntent.startCheckout",
    "domainIntent.versions",
  ],
)
formOnly(
  "commerce",
  "Preorder availability, shipment updates and payment or conversion decisions require the scoped preorder workspace.",
  [
    "preorders.addReview",
    "preorders.addShipmentUpdate",
    "preorders.approveBooking",
    "preorders.assignReview",
    "preorders.booking",
    "preorders.bookings",
    "preorders.cancelBooking",
    "preorders.cancelItem",
    "preorders.closeItem",
    "preorders.conversionReview",
    "preorders.convertBookings",
    "preorders.createItem",
    "preorders.dismissReview",
    "preorders.item",
    "preorders.items",
    "preorders.openItem",
    "preorders.recordRefund",
    "preorders.recordTransfer",
    "preorders.reviews",
    "preorders.setShipping",
    "preorders.shipmentUpdates",
    "preorders.shippingSuggestion",
    "preorders.updateItem",
  ],
)
formOnly(
  "commerce",
  "Trip commands and reconciliation depend on the active trip and its participant context.",
  [
    "shopping.trips.cancel",
    "shopping.trips.command",
    "shopping.trips.detail",
    "shopping.trips.finish",
    "shopping.trips.list",
    "shopping.trips.open",
    "shopping.trips.reconcile",
    "shopping.trips.reopen",
  ],
)
formOnly(
  "commerce",
  "Product selection, prices and edits depend on the shopping catalog and its active scope.",
  [
    "shopping.products.catalog",
    "shopping.products.create",
    "shopping.products.lookup",
    "shopping.products.priceHistory",
    "shopping.products.recent",
    "shopping.products.update",
  ],
)
formOnly(
  "commerce",
  "Shopping access codes, participants, exports and settings require the dedicated shopping interface.",
  [
    "shopping.access",
    "shopping.codes.current",
    "shopping.codes.reissue",
    "shopping.codes.revoke",
    "shopping.export.prices",
    "shopping.export.products",
    "shopping.malls.create",
    "shopping.malls.list",
    "shopping.people.list",
    "shopping.people.remove",
    "shopping.photos.createIntent",
    "shopping.prices.record",
    "shopping.settings.get",
    "shopping.settings.setEnabled",
    "shopping.settings.setExperiences",
    "shopping.shopCode.current",
    "shopping.shopCode.reissue",
  ],
)

excluded("assistant", "Assistant transport or a dedicated assistant flow.", [
  "assistant.*",
  "assistantChannels.*",
  "setupAssistant.*",
  "productAssistant.*",
])
excluded("platform", "Internal QA tooling.", ["qa*"])
excluded(
  "platform",
  "Home card state and first-party lifecycle intent belong to the merchant UI.",
  [
    "growth.activeNudge",
    "growth.dismissNudge",
    "growthIntent.recordSeePlansTap",
  ],
)
excluded(
  "platform",
  "Device sync; assistant writes stay online-only until replay supports them.",
  ["offline.*"],
)
excluded(
  "platform",
  "Client session context; the server supplies assistant scope.",
  [
    "tenant.current",
    "tenant.storeContext",
    "tenant.featureAvailability",
    "tenant.analyticsContext",
  ],
)
formOnly(
  "platform",
  "Creating a Store changes plan usage and setup; use Store management.",
  ["tenant.createStore", "tenant.createInventoryStore"],
)
formOnly(
  "platform",
  "Owner/Admin Store contact settings require explicit form review and current saved contact fields; no assistant configuration mutation or message send.",
  ["stores.contact", "stores.updateContact"],
)
formOnly(
  "platform",
  "Owner/Admin public-listing settings use Store management with an explicit opt-in; no assistant listing read or publication-setting mutation is registered.",
  ["stores.publicListing", "stores.updatePublicListing"],
)
formOnly(
  "platform",
  "Subscription purchase and verification use the billing checkout.",
  [
    "retailOps.subscription",
    "retailOps.createSubscriptionCheckoutIntent",
    "retailOps.checkWebSubscriptionPayment",
    "retailOps.manageWebSubscription",
    "storeSubscriptions.*",
  ],
)
formOnly(
  "platform",
  "Domain purchase and DNS use registrar checkout and verification.",
  ["domains.*"],
)
excluded(
  "finance",
  "Connected bank credentials, private statements, order verification and payout reviews use protected app forms and server approval. Assistant handoffs and scoped status are planned under KBP-14.",
  ["connectedBanking.*"],
)
formOnly(
  "platform",
  "Storefront preview/edit/cancel/publish/rollback use the studio. Only the registered dashboard design read/generate/accept capabilities use shared commands and explicit confirmation.",
  ["storefront.*"],
)
formOnly(
  "platform",
  "AI content drafting is an Owner/Admin Studio form workflow: inspect context/source-template guidance, explicitly generate/refine, edit/review selected fields, then apply only to the unsaved draft. It uses canonical scoped content commands and a durable budgeted job. It adds no assistant tool, publication or provider configuration authority.",
  [
    "storefront.contentContext",
    "storefront.generateContent",
    "storefront.contentGeneration",
    "storefront.cancelContentGeneration",
  ],
)
formOnly(
  "platform",
  "The business logo is an Owner/Admin Settings → Logo form: upload or photo, budgeted AI ideas and clean-up, side-by-side previews, then an explicit Use this logo. It adds no assistant tool, provider configuration or publication authority.",
  ["businessLogo.*"],
)
formOnly(
  "platform",
  "Product reviews are read in the Reviews pages and the catalog item; Owners and Admins reply, hide with a listed reason and show again from the review sheet. Buyers' words are never edited. No assistant tool, publication or customer contact authority.",
  ["productReviews.*"],
)

// Catalog
formOnly(
  "catalog",
  "Exact Business-scoped barcode/SKU identification feeds explicit New sale selection; no assistant scan tool, sale or stock write is registered by this lookup.",
  ["catalog.findByCode"],
)
formOnly(
  "catalog",
  "Store-scoped storefront availability and book-ahead settings use the Catalog form with a reviewed revision. They never alter inventory or grant publication, booking or payment authority.",
  ["catalog.storefront.*"],
)
formOnly(
  "catalog",
  "Dashboard Product Share reads an already public product link for explicit browser Share/Copy; no publishing, provider or model authority.",
  ["catalog.productShare"],
)
formOnly(
  "sales",
  "Manual bank instructions, customer reports and merchant receipt confirmation use the payment-link/review forms. Customer evidence never authorizes a payment; no model or WhatsApp payment approval is enabled.",
  ["businessBanking.*"],
)

formOnly(
  "sales",
  "Website requests inbox: staff review of customer-submitted storefront order and service requests. Confirmation composes the canonical Commercial Order writer with the authenticated staff actor; quotes reuse canonical service quote commands. Customer intent comes only from the storefront form; no model authority.",
  ["storefrontRequests.*"],
)

planned("platform", "G05", [
  "customerMessages.preview",
  "customerMessages.catalog",
  "customerMessages.templateStatus",
])
formOnly(
  "platform",
  "Manual WhatsApp composition/settings and reviewed AI drafts; no assistant provider-send or template-write authority.",
  [
    "customerMessages.prepareOpen",
    "customerMessages.draftWithAi",
    "customerMessages.templates.*",
  ],
)
// Unified Activity/alerts source exists locally; no GENERAL tool is activated.
planned("platform", "S05", [
  "activity.listPage",
  "activity.get",
  "activity.filters",
  "businessNotifications.listMine",
  "businessNotifications.unreadCount",
])
formOnly(
  "platform",
  "Own alert preferences and receipt state stay in the personal inbox until a dedicated confirmed assistant flow is built.",
  [
    "businessNotifications.myPreferences",
    "businessNotifications.updateMyPreferences",
    "businessNotifications.markRead",
    "businessNotifications.archive",
    "businessNotifications.markAllRead",
  ],
)
formOnly(
  "platform",
  "Owner/Admin notification policy and recipient assignments require explicit settings review; no assistant configuration mutation is activated.",
  [
    "businessNotifications.policy",
    "businessNotifications.updatePolicy",
    "businessNotifications.subscriptions",
    "businessNotifications.updateSubscription",
  ],
)
formOnly(
  "platform",
  "Phone alert inbox and push device registration for the signed-in member; the assistant reads alerts through activity and the notification inbox.",
  ["businessAlerts.*"],
)

formOnly(
  "catalog",
  "Generic item editor payload; assistant uses active-Store detail.overview with stock permission filtering.",
  ["catalog.getItem"],
)
formOnly(
  "catalog",
  "Catalog page type and problem counts behind its filters; the assistant counts products with catalog.count and pages them with listItemsPage.",
  ["catalog.attentionSummary"],
)
formOnly(
  "catalog",
  "Dashboard item sheet's whole-item archive (behind a confirm that names the item) and its restore; the assistant drafts unit and variant archives (catalog.archive).",
  ["catalog.archiveItem", "catalog.restoreItem"],
)
excluded(
  "catalog",
  "Unbounded legacy list; assistant uses stable listItemsPage continuation.",
  ["catalog.listItems"],
)
planned("catalog", "B02", ["catalog.categories.*"])
planned("catalog", "B03", [
  "catalog.createItem",
  "catalog.setProductUsage",
  "catalog.*UnitConfiguration*",
  "catalog.*UnitDefinition*",
])
// catalog.archiveOffering/archiveVariant are supported by catalog.archive.
formOnly(
  "catalog",
  "Photo capture, upload, AI generation and refinement belong to the product form; model tools cannot spend generation allowance.",
  ["catalog.photos.*", "catalog.aiImages.*"],
)
formOnly(
  "catalog",
  "Explicit native Catalog sheet/menu commands; assistant model tools cannot invoke these writes. Assistant edits use the narrow price, details, identifier and availability capabilities.",
  ["catalog.updateItem", "catalog.addServiceChoice"],
)

// Customers
planned("customers", "E02", ["customerLedger.*"])
formOnly(
  "customers",
  "Customer funds and refund requests use authenticated Finance forms, bank identity review and canonical ledger commands. Receipt analysis and customer proposals never authorize settlement or refunds; no assistant financial write is enabled.",
  [
    "customerLedger.refundRequests",
    "customerLedger.refundRequestDetail",
    "customerLedger.requestRefund",
    "customerLedger.reserveRefund",
    "customerLedger.cancelRefund",
    "customerLedger.completeRefund",
    "customerLedger.requestRefundDetails",
    "customerLedger.returnOrderFunds",
    "customerLedger.orderReturnReview",
  ],
)
formOnly(
  "customers",
  "Opening debt is captured by Setup and the ledger form; it is not new money.",
  ["customerLedger.recordOpening", "customerLedger.createCustomerWithOpening"],
)
formOnly(
  "customers",
  "Dashboard customer details sheet: contact plus the owner/admin balance in one read. The assistant reads a customer with readCustomer (customers.getById/customers.contact) and balances through customer statements.",
  ["customers.summary"],
)

// Sales
formOnly(
  "sales",
  "Legacy payment/fulfilment lookup exception; assistant uses lookupOpenPage with normal list visibility and continuation.",
  ["orders.lookupOpen"],
)
planned("sales", "B05", [
  "orders.payments",
  "orders.paymentTotals",
  "orders.prepareReceipts",
])
formOnly(
  "sales",
  "Exact totals behind the Orders page filters; the assistant reads orders with listPage and totals with reportSummary.",
  ["orders.listTotals"],
)
formOnly(
  "sales",
  "Slim Sales list rows for the Orders page; the assistant reads orders with listPage.",
  ["orders.listRows"],
)
// Receipt/reminder settings and sales-rep visibility are supported by
// settings.store.read and settings.store.change.
excluded("sales", "Unbounded legacy list; the assistant reads bounded pages.", [
  "orders.list",
  "services.queue",
])

// Inventory
formOnly(
  "inventory",
  "Exact protected stock-editor context and Store-eligible custody choices; no standalone model read tool or confirmation authority. Native stock editors and originals remain in A04 scope.",
  ["inventory.balanceSource", "inventory.custodyAssignees"],
)
formOnly(
  "inventory",
  "Legacy full response; assistant uses balancePage and compatibleTotalsPage, preserving complete source-group totals with response pagination.",
  ["inventory.balanceReport"],
)
formOnly(
  "inventory",
  "Legacy availability may initialize a zero source; assistant uses configuredOfferingAvailability, which never creates missing stock.",
  ["inventory.offeringAvailability"],
)

formOnly(
  "inventory",
  "Count stock sheet: lists this Store's saved count drafts to finish or discard. The assistant reads a saved count with readStockCount and creates new counts itself.",
  ["inventory.stockCounts"],
)
formOnly(
  "inventory",
  "Discarding a saved count draft is a dashboard step with its own confirmation; nothing changes stock. The assistant starts a new count instead.",
  ["inventory.discardStockCount"],
)
planned("inventory", "C03", ["inventory.recordInternalUse"])
formOnly(
  "inventory",
  "Display setting for Running low on the Inventory page; it never changes stock or blocks a sale. The assistant reads Running low from these saved levels (runningLow), or lowStockPage with a threshold the owner gives.",
  ["inventory.lowStockLevel", "inventory.setLowStockLevel"],
)
formOnly(
  "inventory",
  "Stock history pages and category totals behind the Stock history page filters; the assistant reads recent operations with readStockOperations and one original with readStockOperation.",
  ["inventory.operationHistoryPage", "inventory.operationTotals"],
)
formOnly(
  "inventory",
  "Transfers page by page behind the Transfers page filters (status, Coming in / Going out, search); the assistant lists Store transfers with readStockTransfers (inventory.transfers) and opens one with transferReview.",
  ["inventory.transfersPage"],
)
planned("inventory", "C05", ["inventory.reconciliationReport"])
planned("inventory", "G04", [
  "inventory.*Reservation",
  "inventory.reserveOffering",
])
// Source-owned undo of a packing transform (F4.3.03); no assistant draft yet.
planned("inventory", "G04", ["inventory.reverseTransformation"])
formOnly("inventory", "Bulk file export; download it from the page.", [
  "inventory.auditExport",
  "serviceReporting.auditExport",
])

// Services
formOnly(
  "services",
  "Native Assistant card completion receipt; no model creation or channel grant.",
  ["services.assistantJobCard"],
)
planned("services", "D04", ["services.*Intake*"])
planned("services", "D05", ["services.*"])
planned("services", "G05", ["services.*Settings"])
planned("services", "H04", ["services.*Evidence*"])
// Saved Order notes and attachment metadata are not yet exposed by a read tool.
planned("sales", "H04", ["orders.activity.list"])
formOnly("sales", "Video capture and upload belong to the order screen.", [
  "orders.activity.uploadTarget",
  "orders.activity.confirmUpload",
])
formOnly("services", "Bulk queue updates stay in the queue view.", [
  "services.batchUpdate",
])

// Finance
planned("finance", "E01", [
  "finance.book",
  "finance.account*",
  "finance.commandStatus",
])
formOnly("finance", "Opening the Book is a guided setup with fiscal choices.", [
  "finance.setup",
])
formOnly(
  "finance",
  "Shipment drafts, line mapping, reopening and closing need the full shipment form.",
  [
    "finance.shipments.update",
    "finance.shipments.reopen",
    "finance.shipments.mapLine",
    "finance.shipments.close",
  ],
)
planned("finance", "E03", ["finance.*Money*", "finance.moneyMovement"])
planned("finance", "E04", ["finance.*Expense*", "finance.*Bill*"])
planned("finance", "H04", ["finance.expenseReceipts.*"])
planned("finance", "E05", [
  "finance.*Supplier*",
  "finance.*Purchase*",
  "finance.purchase*",
  "finance.supplierOpeningBalance",
])
excluded(
  "finance",
  "Dashboard list projections for Finance pages; the assistant answers these amounts through supplier statements, customer statements and money account balances.",
  [
    "finance.owedSummary",
    "finance.overview",
    "finance.bookStatus",
    "finance.customerBalances",
    "finance.customerBalanceDirectory",
    "finance.supplierDirectory",
  ],
)
planned("finance", "G01", [
  "finance.journal",
  "finance.supplierPayableAging",
  "serviceReporting.summary",
  "serviceCommerce.report*",
])
planned("finance", "G02", [
  "finance.*CashCount",
  "finance.cashCount*",
  "finance.reverseCashAdjustment",
  "finance.periods",
  "finance.periodAudit",
])
formOnly(
  "finance",
  "Period close, reopen and fiscal calendar changes are privileged Finance actions.",
  [
    "finance.changePeriod",
    "finance.configureFiscalCalendar",
    "finance.fiscalCalendar",
    "finance.yearEndPreview",
    "finance.inventoryReconciliation",
    "finance.openingEquityReconciliation",
  ],
)
formOnly(
  "finance",
  "Bank statement import and matching are file-driven reconciliation.",
  ["finance.bankStatements.*"],
)

// Staff
planned("staff", "S01", ["retailOps.staff"])
planned("staff", "S02", ["retailOps.inviteStaff"])

// Service commerce, communications and regulated workflows
formOnly(
  "commerce",
  "Dashboard manager-reviewed staff quote cart. No assistant write or channel activation is added; existing canonical quote authority and customer acceptance remain required.",
  ["serviceAccess.createStaffQuote"],
)
planned("commerce", "G03", ["serviceAssistantBookings.availability"])
planned("commerce", "G03", [
  "serviceAccess.*",
  "serviceCommerce.*Booking",
  "serviceCommerce.sourceBookings",
  "serviceCommerce.staffBookingSlots",
  "serviceCommerce.holdBookingSlot",
  "serviceCommerce.*CatalogOffering",
  "serviceCommerce.attestCatalogAvailability",
  "serviceCommerce.catalogGraduationReadiness",
  "serviceCommerce.catalogMatches",
  "serviceCommerce.createCatalogDraft",
  "serviceCommerce.*QuoteVersion",
  "serviceCommerce.pendingQuoteApprovals",
  "serviceCommerce.quoteApprovalDetail",
  "serviceCommerce.*Fulfillment",
  "serviceCommerce.fulfillmentDetail",
  "serviceCommerce.*Inquiry*",
  "serviceCommerce.sourceProjection",
  "serviceCommerce.submitStaffIntake",
])
planned("catalog", "B02", [
  "serviceCommerce.catalogPricePromotionImpact",
  "serviceCommerce.catalogPriceSuggestions",
  "serviceCommerce.promoteCatalogPrice",
])
planned("commerce", "G05", [
  "serviceCommerce.setActivation",
  "serviceCommerce.updateProfile",
  "serviceCommerce.workspaceAccess",
  "serviceCommerce.issueCustomerActions",
  "serviceCommerce.*BookingCapability",
  "serviceCommerce.*BookingResource",
  "serviceCommerce.*ookingConfiguration",
  "serviceCommerce.*uoteReleaseSettings",
  "serviceCommerce.*toreConversationAvailability*",
  "serviceCommerce.*toreConversationChannelMode*",
  "serviceCommerce.setStoreConversationManualPause",
  "serviceCommerce.storeConversationQueue",
  "serviceCommerce.storeConversationTimeline",
  "serviceCommerce.storeConversationMessagesAfter",
  "serviceCommunications.*",
])
formOnly(
  "commerce",
  "Customer conversations are answered by staff in the inbox, not by the assistant.",
  [
    "serviceCommerce.*StoreConversation",
    "serviceCommerce.*StoreConversationStaffRead",
    "serviceCommerce.*StoreConversationAttachmentViewerGrant",
    "serviceCommerce.eligibleStoreConversationAttendants",
  ],
)
formOnly(
  "commerce",
  "Messaging channel connection uses provider sign-up and credentials.",
  [
    "serviceCommerce.*ChannelAttendant",
    "serviceCommerce.*hannelEmbeddedSignup*",
    "serviceCommerce.channelWorkspace",
    "serviceCommerce.channelSettings",
    "serviceCommerce.*CustomerEntryPoint",
    "serviceCommerce.*CustomerChannel*",
    "serviceCommerce.saveCustomerWhatsAppConnection",
  ],
)
formOnly("privacy", "Private media review requires viewer grants.", [
  "serviceCommerce.mediaAttachment",
  "serviceCommerce.requestMediaViewerGrant",
  "serviceCommerce.verifyMediaObservation",
])
formOnly("privacy", "Policy decisions are compliance controls.", [
  "serviceCommerce.*PolicyDecision",
  "serviceCommerce.policyDecision*",
])
formOnly(
  "commerce",
  "Regulated pharmacy workflow with its own role gates and compliance audit.",
  ["prescriptions.*"],
)

// Newly exposed native Order reads/corrections still await assistant acceptance.
planned("sales", "D01", ["orders.changeOptions"])
planned("sales", "D02", ["orders.timeline"])
planned("sales", "D03", [
  "orders.paymentAccounts",
  "orders.refund",
  "orders.returnItems",
  // Store returns/refunds approval flow (13 Oct 2026); the assistant must
  // respect the Store setting before it can draft either change.
  "orders.changePolicy",
  "orders.pendingChangeApprovals",
  "orders.requestChangeApproval",
  "orders.withdrawChangeApproval",
  "orders.recordApprovedChange",
])
planned("sales", "G05", ["orders.updateChangePolicy"])
excluded(
  "sales",
  "Approving a staff return or refund is the Owner/Admin's own decision.",
  ["orders.decideChangeApproval"],
)

planned("services", "D04", ["serviceAssistantIntake.receipt"])

planned("sales", "G01", [
  "businessReporting.read",
  "orders.salesReport",
  "storefrontAnalytics.summary",
  "storefrontAnalytics.sales",
])
excluded(
  "platform",
  "Live storefront visitor presence and anonymous active cart detail are short-lived Dashboard-only Owner/Admin reads; no model tool or conversational access.",
  ["storefrontAnalytics.live", "storefrontAnalytics.liveCart"],
)

formOnly(
  "platform",
  "Owner signup and storefront preview are explicit forms; no assistant setup, plan selection or public publishing authority.",
  ["tenant.ownerSignupSummary", "tenant.storefrontPreview"],
)

formOnly(
  "services",
  "Native work completion independently of payment; no model-executable command or WhatsApp/mobile rollout added.",
  ["services.completeJob"],
)
formOnly(
  "customers",
  "Returnables history screens: the assistant reads balances and items (returnables.read) and records movements (returnables.movement.record).",
  ["returnables.movements", "returnables.forOrder"],
)
formOnly(
  "customers",
  "Customers page Returnables card: units out and how many customers hold them. The assistant reads balances with readReturnableBalances (returnables.balances).",
  ["returnables.summary"],
)
