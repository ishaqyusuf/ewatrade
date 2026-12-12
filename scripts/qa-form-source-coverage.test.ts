import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  QA_FORM_COVERAGE,
  QA_REACHABLE_RECIPE_IDS,
} from "../packages/utils/src/qa-quick-fill"

type SourceCoverage = {
  formIds?: readonly string[]
  reason?: string
  source: string
}

const MOBILE_FORM_SOURCE_COVERAGE: readonly SourceCoverage[] = [
  {
    reason: "The shopper chooses quantity for the selected product option.",
    source: "apps/mobile/src/components/mobile/shopper/shop-product-screen.tsx",
  },
  {
    reason:
      "Shared floating search trigger and search field, no submitted draft.",
    source: "apps/mobile/src/components/mobile/floating-search-fab.tsx",
  },
  {
    reason:
      "Public replies and moderation decisions require deliberate reviewer input.",
    source:
      "apps/mobile/src/components/mobile/product-reviews/product-review-action-screen.tsx",
  },
  {
    reason:
      "Buyer fulfilment and contact details belong to the shopper, outside merchant QA recipes.",
    source: "apps/mobile/src/components/mobile/shopper/shop-cart-screen.tsx",
  },
  {
    reason:
      "The buyer edits quantities for existing order lines, outside merchant QA recipes.",
    source: "apps/mobile/src/components/mobile/shopper/shop-order-screen.tsx",
  },
  {
    reason:
      "Personal shopping credentials must be supplied by the account owner.",
    source: "apps/mobile/src/components/mobile/shopper/shop-secure-screen.tsx",
  },
  {
    reason: "Shopper receipt amounts must match the actual receipt.",
    source:
      "apps/mobile/src/components/mobile/shopping/receipt/receipt-parts.tsx",
  },
  {
    reason: "A private shopping link must come from the tester.",
    source:
      "apps/mobile/src/components/mobile/shopping/shopping-paste-link.tsx",
  },
  {
    reason: "Account recovery and credentials stay manual.",
    source:
      "apps/mobile/src/components/mobile/shopping/shopping-secure-screen.tsx",
  },
  {
    reason:
      "Personal shopping list and receipt entries use the shopper’s own data.",
    source:
      "apps/mobile/src/components/mobile/shopping/trip/add-item-screen.tsx",
  },
  {
    reason: "In-store price comparison uses the observed shelf price.",
    source:
      "apps/mobile/src/components/mobile/shopping/trip/shelf-price-screen.tsx",
  },

  {
    reason:
      "QA auth preview modal; credentials and verification codes stay manual.",
    source: "apps/mobile/src/app/qa-auth-onboarding-modal.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/appearances/classic/catalog-setup.tsx",
  },
  {
    formIds: ["mobile.order.create"],
    source:
      "apps/mobile/src/components/mobile/appearances/classic/create-sale.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/appearances/classic/selling-unit-editor.tsx",
  },
  {
    formIds: ["mobile.staff.onboarding"],
    source:
      "apps/mobile/src/components/mobile/appearances/classic/staff-onboarding-screen.tsx",
  },
  {
    reason: "Reusable barcode input; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/barcode-field.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-details.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-essentials.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-service.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-view.tsx",
  },
  {
    formIds: ["mobile.catalog.options"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-variant-basics.tsx",
  },
  {
    formIds: ["mobile.catalog.options"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-variant-details.tsx",
  },
  {
    formIds: ["mobile.closeout"],
    source: "apps/mobile/src/components/mobile/closeout/closeout-screen.tsx",
  },
  {
    formIds: ["mobile.customer.create"],
    source: "apps/mobile/src/components/mobile/create-sale-customer-sheet.tsx",
  },
  {
    reason: "Customer-shell messaging is outside Business QA tooling.",
    source:
      "apps/mobile/src/components/mobile/customer-conversations/customer-conversation-composer.tsx",
  },
  {
    reason: "Customer-shell guest notification is outside Business QA tooling.",
    source:
      "apps/mobile/src/components/mobile/customer-conversations/customer-notification-guest-form.tsx",
  },
  {
    formIds: ["mobile.customer-ledger.entry"],
    source:
      "apps/mobile/src/components/mobile/customer-ledger/customer-ledger-command-form.tsx",
  },
  {
    formIds: ["mobile.domain.management"],
    source:
      "apps/mobile/src/components/mobile/domains/domain-management-content.tsx",
  },
  {
    formIds: ["mobile.domain.management"],
    source: "apps/mobile/src/components/mobile/domains/domain-owner-form.tsx",
  },
  {
    reason: "Reusable date field; the parent component owns coverage.",
    source:
      "apps/mobile/src/components/mobile/finance/finance-bank-date-field.tsx",
  },
  {
    formIds: ["mobile.finance.bank-import"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-bank-import-screen.tsx",
  },
  {
    formIds: ["mobile.finance.correction"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-cash-action-form.tsx",
  },
  {
    formIds: ["mobile.finance.cash-count"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-cash-count-form.tsx",
  },
  {
    formIds: ["mobile.finance.bill-payment", "mobile.finance.correction"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-expense-forms.tsx",
  },
  {
    formIds: ["mobile.finance.money"],
    source: "apps/mobile/src/components/mobile/finance/finance-money-form.tsx",
  },
  {
    formIds: ["mobile.finance.correction"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-movement-screen.tsx",
  },
  {
    formIds: ["mobile.finance.period"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-period-screen.tsx",
  },
  {
    formIds: ["mobile.finance.expense"],
    source: "apps/mobile/src/components/mobile/finance/finance-screen.tsx",
  },
  {
    formIds: [
      "mobile.finance.supplier",
      "mobile.finance.supplier-entry",
      "mobile.finance.correction",
    ],
    source:
      "apps/mobile/src/components/mobile/finance/supplier-command-form.tsx",
  },
  {
    formIds: ["mobile.finance.supplier-purchase"],
    source:
      "apps/mobile/src/components/mobile/finance/supplier-purchase-recognition.tsx",
  },
  {
    formIds: ["mobile.finance.supplier-purchase"],
    source:
      "apps/mobile/src/components/mobile/finance/supplier-purchase-settlement-form.tsx",
  },
  {
    reason: "Reusable field primitive; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/form-field.tsx",
  },
  {
    reason: "Reusable composer primitive; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/keyboard-inline-composer.tsx",
  },
  {
    formIds: ["mobile.login"],
    source: "apps/mobile/src/components/mobile/login/login-screen.tsx",
  },
  {
    reason: "Reusable currency input; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/money-field.tsx",
  },
  {
    formIds: ["mobile.business.create"],
    source:
      "apps/mobile/src/components/mobile/new-business/new-business-fields.tsx",
  },
  {
    formIds: ["mobile.order.payment"],
    source:
      "apps/mobile/src/components/mobile/order-detail/order-action-sheets.tsx",
  },
  {
    reason: "Reusable OTP input; verification secrets stay manual.",
    source: "apps/mobile/src/components/mobile/otp-input.tsx",
  },
  {
    formIds: ["mobile.qa-authorization"],
    source: "apps/mobile/src/components/mobile/qa-authorization-sheet.tsx",
  },
  {
    reason: "Reusable quantity input; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/quantity-stepper.tsx",
  },
  {
    formIds: ["mobile.receipt.settings"],
    source:
      "apps/mobile/src/components/mobile/receipts/receipt-settings-screen.tsx",
  },
  {
    formIds: ["mobile.service.job"],
    source:
      "apps/mobile/src/components/mobile/service-jobs/service-intake-form.tsx",
  },
  {
    formIds: ["mobile.service.job"],
    source:
      "apps/mobile/src/components/mobile/service-jobs/service-offering-choices.tsx",
  },
  {
    formIds: ["mobile.service.job"],
    source:
      "apps/mobile/src/components/mobile/service-jobs/service-payment-sheet.tsx",
  },
  {
    formIds: ["mobile.service.job"],
    source:
      "apps/mobile/src/components/mobile/service-jobs/service-status-sheet.tsx",
  },
  {
    formIds: ["mobile.customer.message"],
    source:
      "apps/mobile/src/components/mobile/service-jobs/service-text-sheet.tsx",
  },
  {
    formIds: ["mobile.staff.invite"],
    source:
      "apps/mobile/src/components/mobile/staff/staff-invitation-sheet.tsx",
  },
  {
    formIds: ["mobile.inventory.stock-intake"],
    source:
      "apps/mobile/src/components/mobile/stock-intake/stock-categories-input.tsx",
  },
  {
    formIds: ["mobile.inventory.stock-intake"],
    source:
      "apps/mobile/src/components/mobile/stock-intake/stock-intake-fields.tsx",
  },
  {
    formIds: ["mobile.inventory.unit-conversion"],
    source:
      "apps/mobile/src/components/mobile/unit-conversion/unit-conversion-screen.tsx",
  },
  {
    formIds: ["mobile.verify-email"],
    source:
      "apps/mobile/src/components/mobile/verify-email/verify-email-screen.tsx",
  },
  {
    reason: "Reusable input primitive; the parent component owns coverage.",
    source: "apps/mobile/src/components/ui/Input.tsx",
  },
  {
    reason: "Reusable input primitive; the parent component owns coverage.",
    source: "apps/mobile/src/components/ui/input-2.tsx",
  },
  {
    reason: "Reusable textarea primitive; the parent component owns coverage.",
    source: "apps/mobile/src/components/ui/textarea.tsx",
  },
  {
    reason: "WhatsApp verification code entry; codes stay manual.",
    source: "apps/mobile/src/components/mobile/account-phone-screen.tsx",
  },
  {
    formIds: ["mobile.order.create"],
    source:
      "apps/mobile/src/components/mobile/appearances/classic/create-sale-checkout.tsx",
  },
  {
    reason: "Assistant chat composer; free text is the tester's own prompt.",
    source:
      "apps/mobile/src/components/mobile/assistant/ask-assistant-live.tsx",
  },
  {
    reason:
      "Assistant QA preview harness; it drives scripted scenes, not a submitted form.",
    source: "apps/mobile/src/components/mobile/assistant/ask-assistant-qa.tsx",
  },
  {
    reason:
      "Shared assistant chat primitives; the composer owner covers coverage.",
    source: "apps/mobile/src/components/mobile/assistant/assistant-ui.tsx",
  },
  {
    reason: "Product photo capture; private media is never generated.",
    source:
      "apps/mobile/src/components/mobile/catalog-item/catalog-image-add-flow.tsx",
  },
  {
    reason: "Product photo editor; private media is never generated.",
    source:
      "apps/mobile/src/components/mobile/catalog-item/catalog-images-editor.tsx",
  },
  {
    reason: "Photo library search; media choices stay manual.",
    source:
      "apps/mobile/src/components/mobile/catalog-item/catalog-photo-gallery-picker.tsx",
  },
  {
    reason:
      "Single reorder-level number on an existing product; requires a saved product.",
    source:
      "apps/mobile/src/components/mobile/catalog-item/low-stock-level-screen.tsx",
  },
  {
    formIds: ["mobile.catalog.options"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-options.tsx",
  },
  {
    formIds: ["mobile.catalog.item"],
    source:
      "apps/mobile/src/components/mobile/catalog-setup/classic-detail-editors.tsx",
  },
  {
    formIds: ["mobile.order.create"],
    source:
      "apps/mobile/src/components/mobile/create-sale/catalog-free-sale-lines.tsx",
  },
  {
    formIds: ["mobile.order.create"],
    source:
      "apps/mobile/src/components/mobile/create-sale/checkout-returnables.tsx",
  },
  {
    reason:
      "Customer opening balance posts to the ledger; amounts stay manual.",
    source:
      "apps/mobile/src/components/mobile/customer-book/starting-balance-field.tsx",
  },
  {
    formIds: ["mobile.customer-ledger.entry"],
    source:
      "apps/mobile/src/components/mobile/customer-ledger/account-message.tsx",
  },
  {
    reason: "Refund review moves money; decisions stay manual.",
    source:
      "apps/mobile/src/components/mobile/customer-ledger/customer-refund-detail.tsx",
  },
  {
    reason: "Refund requests move money; amounts stay manual.",
    source:
      "apps/mobile/src/components/mobile/customer-ledger/customer-refund-request-form.tsx",
  },
  {
    formIds: ["mobile.customer-ledger.entry"],
    source:
      "apps/mobile/src/components/mobile/customer-ledger/ledger-effective-time-field.tsx",
  },
  {
    reason: "Order returns reverse stock and money; quantities stay manual.",
    source:
      "apps/mobile/src/components/mobile/customer-ledger/order-returns/order-return-form.tsx",
  },
  {
    formIds: ["mobile.customer.message"],
    source:
      "apps/mobile/src/components/mobile/customer-messages/message-composer.tsx",
  },
  {
    formIds: ["mobile.customer.message"],
    source:
      "apps/mobile/src/components/mobile/customer-messages/message-screen.tsx",
  },
  {
    formIds: ["mobile.order.reminder-settings"],
    source:
      "apps/mobile/src/components/mobile/customer-messages/settings-screen.tsx",
  },
  {
    reason:
      "Connected-bank payment match uses real bank references; it stays manual.",
    source:
      "apps/mobile/src/components/mobile/finance/connected-order-payment.tsx",
  },
  {
    reason:
      "Bank payout details are financial identifiers and are never generated.",
    source:
      "apps/mobile/src/components/mobile/finance/finance-bank-details-screen.tsx",
  },
  {
    formIds: ["mobile.finance.bank-import"],
    source:
      "apps/mobile/src/components/mobile/finance/finance-bank-match-parts.tsx",
  },
  {
    reason:
      "Connected-bank transfer recipient; provider money movement stays manual.",
    source:
      "apps/mobile/src/components/mobile/finance/finance-connected-money-recipient.tsx",
  },
  {
    reason: "Connected-bank payouts move real money; they stay manual.",
    source:
      "apps/mobile/src/components/mobile/finance/finance-connected-payouts.tsx",
  },
  {
    reason: "Connected-bank statement filters; not a submitted draft.",
    source:
      "apps/mobile/src/components/mobile/finance/finance-connected-statements.tsx",
  },
  {
    reason: "Reusable search control; it does not own a submitted draft.",
    source: "apps/mobile/src/components/mobile/floating-search-field.tsx",
  },
  {
    reason: "Reusable amount input; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/green-till/big-amount-field.tsx",
  },
  {
    reason:
      "Offline recovery review replays queued records; values come from the device queue.",
    source: "apps/mobile/src/components/mobile/offline-recovery-review.tsx",
  },
  {
    reason:
      "Unrouted legacy signup start screen; owner signup now starts at the account step.",
    source:
      "apps/mobile/src/components/mobile/onboarding/signup-start-screen.tsx",
  },
  {
    reason:
      "Order changes need an existing order and approval; they stay manual.",
    source:
      "apps/mobile/src/components/mobile/order-detail/order-change-sheet.tsx",
  },
  {
    reason:
      "Order notes and photos on an existing order; private media is never generated.",
    source:
      "apps/mobile/src/components/mobile/order-detail/order-notes-photos.tsx",
  },
  {
    reason: "Approval decisions are manual by design.",
    source:
      "apps/mobile/src/components/mobile/orders/change-approvals-screen.tsx",
  },
  {
    reason:
      "Payment-link message wording on an existing link; it stays manual.",
    source:
      "apps/mobile/src/components/mobile/payment-links/customer-message-editor.tsx",
  },
  {
    reason: "Payment links reach a live payment provider; they stay manual.",
    source:
      "apps/mobile/src/components/mobile/payment-links/payment-link-screen.tsx",
  },
  {
    reason:
      "Customer payment-report review is a money decision; it stays manual.",
    source:
      "apps/mobile/src/components/mobile/payment-links/payment-report-screen.tsx",
  },
  {
    reason:
      "Account-deletion contact and verification code are irreversible; they stay manual.",
    source: "apps/mobile/src/components/mobile/phone-deletion-contact.tsx",
  },
  {
    reason: "Reusable phone input; the parent component owns coverage.",
    source: "apps/mobile/src/components/mobile/phone-field.tsx",
  },
  {
    reason:
      "QA phone-entry picker chooses a tester identity; it is not fixture data.",
    source: "apps/mobile/src/components/mobile/qa-phone-entry-picker.tsx",
  },
  {
    reason:
      "Offline sale correction edits a queued record; values come from the device queue.",
    source: "apps/mobile/src/components/mobile/quick-sale-correction-sheet.tsx",
  },
  {
    reason:
      "Returnable returns need an outstanding customer balance; they stay manual.",
    source:
      "apps/mobile/src/components/mobile/returnables/record-return-screen.tsx",
  },
  {
    reason:
      "Setup assistant record editor; values come from the assistant's draft.",
    source:
      "apps/mobile/src/components/mobile/setup-assistant/setup-record-editor.tsx",
  },
  {
    reason:
      "Shipments need existing suppliers and stock items; landed costs stay manual.",
    source:
      "apps/mobile/src/components/mobile/shipments/shipment-draft-screen.tsx",
  },
  {
    reason:
      "Shipment landed-cost review on an existing shipment; it stays manual.",
    source: "apps/mobile/src/components/mobile/shipments/shipment-screen.tsx",
  },
  {
    formIds: ["mobile.signup.account"],
    source:
      "apps/mobile/src/components/mobile/sign-up/owner-account-screen.tsx",
  },
  {
    formIds: ["mobile.signup.group"],
    source: "apps/mobile/src/components/mobile/sign-up/owner-group-step.tsx",
  },
  {
    formIds: ["mobile.signup.store"],
    source: "apps/mobile/src/components/mobile/sign-up/owner-store-step.tsx",
  },
  {
    formIds: ["mobile.signup.types"],
    source: "apps/mobile/src/components/mobile/sign-up/owner-type-picker.tsx",
  },
  {
    formIds: ["mobile.signup.account"],
    source: "apps/mobile/src/components/mobile/sign-up/store-link-field.tsx",
  },
  {
    formIds: ["mobile.inventory.stock-intake"],
    source:
      "apps/mobile/src/components/mobile/stock-intake/exact-quantity-stepper.tsx",
  },
  {
    reason:
      "Website order requests come from real customers; responses stay manual.",
    source:
      "apps/mobile/src/components/mobile/website-requests/website-request-action-screen.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-cash-count-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-change-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-money-account-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-money-operation-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-order-operation-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-payment-out-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-product-variants.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-proposal-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-quote-decision-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-service-intake-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-service-message-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-service-work-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-simple-sale-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-staff-invitation-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-staff-status-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-stock-balance-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/mobile/src/components/mobile/assistant/general-stock-editor-parts.tsx",
  },
]

const RECIPE_SOURCE_OWNERS: Record<
  (typeof QA_REACHABLE_RECIPE_IDS)[number],
  string
> = {
  "dashboard.catalog.item":
    "apps/dashboard/src/components/catalog-item/form.tsx",
  "dashboard.customer.create":
    "apps/dashboard/src/components/customers/customer-form-sheet.tsx",
  "dashboard.finance.expense":
    "apps/dashboard/src/components/finance/expense-form.tsx",
  "dashboard.finance.supplier":
    "apps/dashboard/src/components/finance/supplier-form.tsx",
  "dashboard.inventory.operation":
    "apps/dashboard/src/components/inventory/inventory-operation-form.tsx",
  "dashboard.order.create":
    "apps/dashboard/src/components/orders/order-form.tsx",
  "dashboard.service.intake":
    "apps/dashboard/src/components/service-work/service-intake-form.tsx",
  "dashboard.service.message":
    "apps/dashboard/src/components/tables/service-work/bottom-bar.tsx",
  "dashboard.staff.invite":
    "apps/dashboard/src/components/staff/staff-invite-content.tsx",
  "dashboard.store-conversation.assignment":
    "apps/dashboard/src/components/store-conversations/store-conversation-sheet-content.tsx",
  "dashboard.store-conversation.reply":
    "apps/dashboard/src/components/store-conversations/store-conversation-sheet-content.tsx",
  "marketing.lead": "apps/marketing/src/components/lead-capture-form.tsx",
  "mobile.business.create":
    "apps/mobile/src/components/mobile/new-business/new-business-screen.tsx",
  "mobile.catalog.item":
    "apps/mobile/src/components/mobile/catalog-setup/catalog-setup-view.tsx",
  "mobile.catalog.options":
    "apps/mobile/src/components/mobile/catalog-setup/catalog-variant-fields.tsx",
  "mobile.closeout":
    "apps/mobile/src/components/mobile/closeout/closeout-screen.tsx",
  "mobile.customer.create":
    "apps/mobile/src/components/mobile/create-sale-customer-sheet.tsx",
  "mobile.customer.message":
    "apps/mobile/src/components/mobile/service-jobs/service-text-sheet.tsx",
  "mobile.finance.expense":
    "apps/mobile/src/components/mobile/finance/finance-screen.tsx",
  "mobile.finance.supplier":
    "apps/mobile/src/components/mobile/finance/supplier-command-form.tsx",
  "mobile.inventory.stock-intake":
    "apps/mobile/src/components/mobile/stock-intake/stock-intake-screen.tsx",
  "mobile.inventory.unit-conversion":
    "apps/mobile/src/components/mobile/unit-conversion/unit-conversion-screen.tsx",
  "mobile.order.create":
    "apps/mobile/src/components/mobile/appearances/classic/create-sale-items.tsx",
  "mobile.order.payment":
    "apps/mobile/src/components/mobile/order-detail/order-detail-screen.tsx",
  "mobile.order.reminder-settings":
    "apps/mobile/src/app/order-reminder-settings-modal.tsx",
  "mobile.service.job":
    "apps/mobile/src/components/mobile/service-jobs/service-intake-form.tsx",
  "mobile.signup.account":
    "apps/mobile/src/components/mobile/sign-up/owner-account-screen.tsx",
  "mobile.staff.invite":
    "apps/mobile/src/components/mobile/staff/staff-invitation-sheet.tsx",
  "signup.business":
    "packages/onboarding/src/components/signup/step-business.tsx",
  "signup.owner": "packages/onboarding/src/components/signup/step-owner.tsx",
  "signup.workspace":
    "packages/onboarding/src/components/signup/step-workspace.tsx",
}

const WEB_FORM_SOURCE_COVERAGE: readonly SourceCoverage[] = [
  {
    formIds: ["marketing.login"],
    source: "apps/dashboard/src/components/auth/login-form.tsx",
  },
  {
    reason: "Staff activation verifies identity with a code; it stays manual.",
    source: "apps/dashboard/src/components/auth/staff-onboarding-form.tsx",
  },
  {
    formIds: ["dashboard.catalog.item"],
    source: "apps/dashboard/src/components/catalog-item/form.tsx",
  },
  {
    formIds: ["dashboard.compliance.pharmacy.settings"],
    source:
      "apps/dashboard/src/components/compliance/pharmacy-compliance-setup.tsx",
  },
  {
    formIds: ["dashboard.customer.channel-connection"],
    source:
      "apps/dashboard/src/components/customer-channels/connection-form.tsx",
  },
  {
    formIds: ["dashboard.customer.channel-availability"],
    source:
      "apps/dashboard/src/components/customer-channels/conversation-availability-form.tsx",
  },
  {
    formIds: ["dashboard.customer.channel-mode"],
    source:
      "apps/dashboard/src/components/customer-channels/conversation-mode-form.tsx",
  },
  {
    formIds: ["dashboard.customer.quote-approval"],
    source:
      "apps/dashboard/src/components/customer-channels/quote-approval-form.tsx",
  },
  {
    formIds: ["dashboard.customer.quote-release"],
    source:
      "apps/dashboard/src/components/customer-channels/quote-release-policy-form.tsx",
  },
  {
    formIds: ["dashboard.customer.store-binding"],
    source:
      "apps/dashboard/src/components/customer-channels/store-binding-form.tsx",
  },
  {
    formIds: ["dashboard.customer.team-routing"],
    source:
      "apps/dashboard/src/components/customer-channels/team-routing-form.tsx",
  },
  {
    formIds: ["dashboard.customer-ledger.entry"],
    source:
      "apps/dashboard/src/components/customer-ledger/forms/command-form.tsx",
  },
  {
    formIds: [
      "dashboard.domain.purchase.owner",
      "dashboard.domain.purchase.search",
    ],
    source: "apps/dashboard/src/components/domains/domain-purchase-flow.tsx",
  },
  {
    formIds: ["dashboard.domain.external"],
    source: "apps/dashboard/src/components/domains/external-domain-flow.tsx",
  },
  {
    formIds: ["dashboard.finance.account"],
    source: "apps/dashboard/src/components/finance/account-form.tsx",
  },
  {
    formIds: ["dashboard.finance.bank-import"],
    source: "apps/dashboard/src/components/finance/bank-import-form.tsx",
  },
  {
    formIds: ["dashboard.finance.bank-match"],
    source: "apps/dashboard/src/components/finance/bank-match-form.tsx",
  },
  {
    formIds: ["dashboard.finance.bank-correction"],
    source:
      "apps/dashboard/src/components/finance/bank-owned-correction-form.tsx",
  },
  {
    formIds: ["dashboard.finance.bill-correction"],
    source: "apps/dashboard/src/components/finance/bill-correction-form.tsx",
  },
  {
    formIds: ["dashboard.finance.bill-payment"],
    source: "apps/dashboard/src/components/finance/bill-payment-form.tsx",
  },
  {
    formIds: ["dashboard.finance.cash-adjustment"],
    source: "apps/dashboard/src/components/finance/cash-adjustment-form.tsx",
  },
  {
    formIds: ["dashboard.finance.cash-adjustment-reversal"],
    source:
      "apps/dashboard/src/components/finance/cash-adjustment-reversal-form.tsx",
  },
  {
    formIds: ["dashboard.finance.cash-count"],
    source: "apps/dashboard/src/components/finance/cash-count-form.tsx",
  },
  {
    formIds: ["dashboard.finance.expense"],
    source: "apps/dashboard/src/components/finance/expense-form.tsx",
  },
  {
    formIds: ["dashboard.finance.money"],
    source: "apps/dashboard/src/components/finance/money-form.tsx",
  },
  {
    formIds: ["dashboard.finance.money-reversal"],
    source: "apps/dashboard/src/components/finance/money-reversal-form.tsx",
  },
  {
    formIds: ["dashboard.finance.period"],
    source: "apps/dashboard/src/components/finance/period-form.tsx",
  },
  {
    formIds: ["dashboard.finance.setup"],
    source: "apps/dashboard/src/components/finance/setup-form.tsx",
  },
  {
    formIds: ["dashboard.finance.supplier-entry"],
    source: "apps/dashboard/src/components/finance/supplier-entry-form.tsx",
  },
  {
    formIds: ["dashboard.finance.supplier"],
    source: "apps/dashboard/src/components/finance/supplier-form.tsx",
  },
  {
    formIds: [
      "dashboard.prescription.fulfillment.pickup-ready",
      "dashboard.prescription.fulfillment.pickup-collect",
      "dashboard.prescription.fulfillment.pickup-exception",
      "dashboard.prescription.fulfillment.delivery-pack",
      "dashboard.prescription.fulfillment.delivery-courier",
      "dashboard.prescription.fulfillment.delivery-outcome",
      "dashboard.prescription.fulfillment.delivery-reassignment",
    ],
    source:
      "apps/dashboard/src/components/prescriptions/prescription-fulfillment-panel.tsx",
  },
  {
    formIds: ["dashboard.prescription.intake"],
    source:
      "apps/dashboard/src/components/prescriptions/prescription-intake-form.tsx",
  },
  {
    formIds: [
      "dashboard.prescription.operations.delivery-zone",
      "dashboard.prescription.operations.manual-fee-review",
      "dashboard.prescription.operations.privacy-retention",
      "dashboard.prescription.operations.privacy-request",
      "dashboard.prescription.operations.incident-control",
      "dashboard.prescription.operations.incident-resolution",
    ],
    source:
      "apps/dashboard/src/components/prescriptions/prescription-operations-setup.tsx",
  },
  {
    formIds: ["dashboard.prescription.whatsapp"],
    source:
      "apps/dashboard/src/components/prescriptions/whatsapp-connection-setup.tsx",
  },
  {
    reason:
      "QA profile chooser; the QA domain and credentials are never fixture data.",
    source: "apps/dashboard/src/components/qa/qa-login-entry.tsx",
  },
  {
    reason:
      "Reusable search form; parent filters such as dashboard.prescription.search and dashboard.store-conversation.filter own coverage.",
    source: "apps/dashboard/src/components/search-field.tsx",
  },
  {
    formIds: ["dashboard.booking.workspace"],
    source:
      "apps/dashboard/src/components/service-commerce/booking/booking-workspace.tsx",
  },
  {
    formIds: ["dashboard.service.catalog-draft"],
    source:
      "apps/dashboard/src/components/service-commerce/catalog-adoption/catalog-draft-form.tsx",
  },
  {
    formIds: ["dashboard.service.catalog-graduation"],
    source:
      "apps/dashboard/src/components/service-commerce/catalog-adoption/catalog-graduation-form.tsx",
  },
  {
    formIds: ["dashboard.catalog.promotion"],
    source:
      "apps/dashboard/src/components/service-commerce/catalog-adoption/catalog-price-promotion-form.tsx",
  },
  {
    formIds: ["dashboard.service.media-observation"],
    source:
      "apps/dashboard/src/components/service-commerce/media/observation-form.tsx",
  },
  {
    reason:
      "Reviews an assistant-generated draft; values come from the assistant.",
    source:
      "apps/dashboard/src/components/setup-assistant/setup-draft-card.tsx",
  },
  {
    formIds: ["dashboard.staff.invite"],
    source: "apps/dashboard/src/components/staff/staff-invite-content.tsx",
  },
  {
    formIds: ["dashboard.store-conversation.moderation"],
    source:
      "apps/dashboard/src/components/store-conversations/conversation-moderation-form.tsx",
  },
  {
    reason:
      "Abuse reports describe real conversations; they are never Quick Filled.",
    source:
      "apps/dashboard/src/components/store-conversations/conversation-report-form.tsx",
  },
  {
    formIds: [
      "dashboard.store-conversation.reply",
      "dashboard.store-conversation.assignment",
    ],
    source:
      "apps/dashboard/src/components/store-conversations/store-conversation-sheet-content.tsx",
  },
  {
    reason: "Additional-store creation is not inventoried for QA Quick Fill.",
    source: "apps/dashboard/src/components/stores/create-store-form.tsx",
  },
  {
    formIds: ["marketing.lead"],
    source: "apps/marketing/src/components/lead-capture-form.tsx",
  },
  {
    reason:
      "Account deletion requests are irreversible and code-verified; they stay manual.",
    source:
      "apps/marketing/src/components/legal/external-deletion-request-form.tsx",
  },
  {
    formIds: ["marketing.qa-authorization"],
    source: "packages/onboarding/src/components/qa/qa-web-accelerator.tsx",
  },
  {
    formIds: ["signup.business"],
    source: "packages/onboarding/src/components/signup/step-business.tsx",
  },
  {
    reason:
      "Legal acceptance must be given by the account owner; it stays manual.",
    source: "packages/onboarding/src/components/signup/step-legal.tsx",
  },
  {
    formIds: ["signup.owner"],
    source: "packages/onboarding/src/components/signup/step-owner.tsx",
  },
  {
    formIds: ["signup.workspace"],
    source: "packages/onboarding/src/components/signup/step-workspace.tsx",
  },
  {
    reason: "Password recovery handles credentials and codes; it stays manual.",
    source: "apps/dashboard/src/components/auth/password-recovery-form.tsx",
  },
  {
    reason: "Photo library search; media choices stay manual.",
    source:
      "apps/dashboard/src/components/catalog-item/catalog-photo-gallery-dialog.tsx",
  },
  {
    formIds: ["dashboard.compliance.pharmacy.role"],
    source: "apps/dashboard/src/components/compliance/pharmacy-staff-roles.tsx",
  },
  {
    reason: "Connected-bank provider credentials are never generated.",
    source: "apps/dashboard/src/components/connected-banking/connect-form.tsx",
  },
  {
    reason: "Connected-bank payouts move real money; they stay manual.",
    source:
      "apps/dashboard/src/components/connected-banking/connected-payouts.tsx",
  },
  {
    reason: "Connected-bank statement filters; not a submitted draft.",
    source:
      "apps/dashboard/src/components/connected-banking/connected-statement-entries.tsx",
  },
  {
    reason: "Refund requests move money; amounts stay manual.",
    source:
      "apps/dashboard/src/components/customer-ledger/refunds/refund-request-form.tsx",
  },
  {
    reason:
      "AI draft review; wording comes from the assistant and is approved by hand.",
    source:
      "apps/dashboard/src/components/customer-messages/ai-draft-review.tsx",
  },
  {
    formIds: ["dashboard.customer.create"],
    source: "apps/dashboard/src/components/customers/customer-form-sheet.tsx",
  },
  {
    reason: "Payment settings expose real account details; they stay manual.",
    source:
      "apps/dashboard/src/components/finance/account-payment-settings-form.tsx",
  },
  {
    reason:
      "Bank payout details are financial identifiers and are never generated.",
    source: "apps/dashboard/src/components/finance/bank-details-form.tsx",
  },
  {
    reason: "Undo reverses a posted supplier entry; it stays manual.",
    source:
      "apps/dashboard/src/components/finance/supplier-entry-undo-form.tsx",
  },
  {
    reason:
      "Supplier payments move money against existing bills; they stay manual.",
    source: "apps/dashboard/src/components/finance/supplier-payment-form.tsx",
  },
  {
    reason: "Year-end settings change closed periods; they stay manual.",
    source: "apps/dashboard/src/components/finance/year-end-settings-form.tsx",
  },
  {
    reason: "Assistant chat composer; free text is the tester's own prompt.",
    source:
      "apps/dashboard/src/components/general-assistant/assistant-composer.tsx",
  },
  {
    reason: "Design fixture; not a shipped form.",
    source:
      "apps/dashboard/src/components/general-assistant/order-preparation-editor.fixture.tsx",
  },
  {
    reason: "Design fixture; not a shipped form.",
    source:
      "apps/dashboard/src/components/general-assistant/product-preparation-editor.fixture.tsx",
  },
  {
    reason: "Design fixture; not a shipped form.",
    source:
      "apps/dashboard/src/components/general-assistant/sale-description-editors.fixture.tsx",
  },
  {
    reason: "Notification policy toggles; no generated values.",
    source:
      "apps/dashboard/src/components/notifications/notification-policy-content.tsx",
  },
  {
    reason:
      "Notification subscriptions bind real contact channels; they stay manual.",
    source:
      "apps/dashboard/src/components/notifications/notification-subscription-content.tsx",
  },
  {
    reason:
      "Owner setup runs after account creation; business details follow the signup recipes.",
    source: "apps/dashboard/src/components/owner-signup/owner-setup.tsx",
  },
  {
    reason:
      "Public customer payment claim; customer-facing surfaces are excluded.",
    source: "apps/dashboard/src/components/public-payment/claim-reveal.tsx",
  },
  {
    reason: "Appointment actions need existing bookings; they stay manual.",
    source:
      "apps/dashboard/src/components/service-commerce/booking/booking-appointments.tsx",
  },
  {
    reason: "Setup assistant composer; free text is the tester's own prompt.",
    source: "apps/dashboard/src/components/setup-assistant/setup-composer.tsx",
  },
  {
    reason: "Staff directory search; not a submitted draft.",
    source: "apps/dashboard/src/components/staff-directory-sheet-header.tsx",
  },
  {
    reason: "Staff access changes are security-sensitive; they stay manual.",
    source: "apps/dashboard/src/components/staff/staff-access-form.tsx",
  },
  {
    reason: "Storefront content editor context; the page editors own coverage.",
    source:
      "apps/dashboard/src/components/storefront/storefront-content-context.tsx",
  },
  {
    reason: "Design fixture; not a shipped form.",
    source:
      "apps/dashboard/src/components/stores/store-contact-row.fixture.tsx",
  },
  {
    reason:
      "Store contact edits are public business details; they stay manual.",
    source: "apps/dashboard/src/components/stores/store-contact-row.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-bill-correction-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-bill-payment-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-cash-count-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-catalog-archive-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-closeout-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-customer-credit-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-customer-receipt-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-expense-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-held-credit-refund-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-money-movement-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-order-amendment-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-order-preparation-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-payment-links-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-product-create-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-product-return-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-proposal-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-purchase-recognition-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-purchase-recording-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-purchase-registration-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-quote-decision-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-service-intake-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-service-message-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-service-work-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-staff-access-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-staff-invitation-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-staff-removal-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-staff-status-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-adjustment-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-count-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-custody-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-receipt-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-transfer-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-stock-transform-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-store-settings-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-supplier-allocation-release-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-supplier-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-supplier-opening-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-supplier-settlement-editor.tsx",
  },
  {
    reason:
      "Assistant proposal editor; values come from the assistant's draft and are confirmed by hand.",
    source:
      "apps/dashboard/src/components/general-assistant/general-unit-editor.tsx",
  },
  {
    reason: "Public business page; customer-facing surfaces are excluded.",
    source: "apps/marketing/src/app/b/[slug]/page.tsx",
  },
  {
    reason: "Test file; not a shipped form.",
    source: "apps/marketing/src/app/delete-account/page.test.tsx",
  },
  {
    reason:
      "Public availability lookup. Business names are visitor-supplied and excluded from analytics.",
    source: "apps/marketing/src/components/domains/domain-landing.tsx",
  },
  {
    formIds: ["dashboard.domain.purchase.search"],
    source:
      "apps/dashboard/src/components/domain-intent/domain-search-panel.tsx",
  },
  {
    formIds: ["dashboard.domain.purchase.owner"],
    source: "apps/dashboard/src/components/domain-intent/domain-payment.tsx",
  },
  {
    reason:
      "Public Assistant conversation. The sign-up form belongs to the dashboard.",
    source:
      "apps/marketing/src/components/marketing/assistant/assistant-panel.tsx",
  },
  {
    reason: "Signup assistant chat; free text is the tester's own prompt.",
    source: "packages/onboarding/src/components/signup/signup-chat.tsx",
  },
  {
    reason: "Signup flow shell; the step components own coverage.",
    source: "packages/onboarding/src/components/signup/signup-flow.tsx",
  },
  {
    reason: "Signup entry choice; credentials stay manual.",
    source: "packages/onboarding/src/components/signup/signup-start.tsx",
  },
]

const repoRoot = resolve(import.meta.dir, "..")

function countHtmlForms(source: string) {
  return source.match(/<form\b/g)?.length ?? 0
}

function discoverWebFormSources() {
  // Marketing signup and QA entry forms now live in the shared onboarding
  // package; the marketing app only re-exports them.
  const globs = [
    new Bun.Glob("apps/{dashboard,marketing}/src/**/*.tsx"),
    new Bun.Glob("packages/onboarding/src/**/*.tsx"),
  ]
  return globs
    .flatMap((glob) => [...glob.scanSync({ cwd: repoRoot })])
    .filter((source) =>
      readFileSync(resolve(repoRoot, source), "utf8").includes("<form"),
    )
    .sort()
}

function discoverMobileFormSources() {
  const glob = new Bun.Glob("apps/mobile/src/**/*.tsx")
  const fieldPattern =
    /<(?:FormField|Input|KeyboardInlineComposer|MoneyField|OtpInput|QuantityStepper|TextInput|Textarea)\b/
  return [...glob.scanSync({ cwd: repoRoot })]
    .filter((source) =>
      fieldPattern.test(readFileSync(resolve(repoRoot, source), "utf8")),
    )
    .sort()
}

describe("QA website source-form coverage", () => {
  test("requires every current form-bearing source file to be classified", () => {
    expect(
      WEB_FORM_SOURCE_COVERAGE.map((entry) => entry.source).sort(),
    ).toEqual(discoverWebFormSources())
  })

  test("requires every physical form and mapped logical form to stay declared", () => {
    const declared = new Set(QA_FORM_COVERAGE.map((entry) => entry.formId))
    for (const entry of WEB_FORM_SOURCE_COVERAGE) {
      expect(Boolean(entry.reason) !== Boolean(entry.formIds?.length)).toBe(
        true,
      )
      if (!entry.formIds) continue
      const source = readFileSync(resolve(repoRoot, entry.source), "utf8")
      expect(countHtmlForms(source)).toBe(entry.formIds.length)
      expect(entry.formIds.every((formId) => declared.has(formId))).toBe(true)
    }
  })
})

describe("QA mobile source-form coverage", () => {
  test("requires every current field-bearing source file to be classified", () => {
    expect(
      MOBILE_FORM_SOURCE_COVERAGE.map((entry) => entry.source).sort(),
    ).toEqual(discoverMobileFormSources())
  })

  test("requires an inventoried form or an explicit non-form boundary", () => {
    const declared = new Set(QA_FORM_COVERAGE.map((entry) => entry.formId))
    for (const entry of MOBILE_FORM_SOURCE_COVERAGE) {
      expect(Boolean(entry.reason) !== Boolean(entry.formIds?.length)).toBe(
        true,
      )
      expect(
        entry.formIds?.every((formId) => declared.has(formId)) ?? true,
      ).toBe(true)
    }
  })
})

describe("QA recipe source reachability", () => {
  test("requires every declared recipe id in exactly one client source file", () => {
    expect(Object.keys(RECIPE_SOURCE_OWNERS).sort()).toEqual(
      [...QA_REACHABLE_RECIPE_IDS].sort(),
    )
    for (const formId of QA_REACHABLE_RECIPE_IDS) {
      const source = RECIPE_SOURCE_OWNERS[formId]
      const content = readFileSync(resolve(repoRoot, source), "utf8")
      expect(content).toMatch(/Qa(?:Dashboard)?QuickFill/)
    }
  })

  test("keeps marker-bearing labels inside production-aliased controls", () => {
    for (const source of new Set(Object.values(RECIPE_SOURCE_OWNERS))) {
      const content = readFileSync(resolve(repoRoot, source), "utf8")
      expect(content).not.toMatch(/label=["']Quick Fill|["']QA accelerator/)
    }
  })
})
