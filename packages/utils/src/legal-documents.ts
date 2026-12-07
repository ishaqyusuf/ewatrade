/** Source versions stay immutable once approved and used for acceptance. */
export const LEGAL_DOCUMENT_VERSION = "2026-12-07-ai-image-library-1"
export const LEGAL_DOCUMENT_STATUS: "draft" | "approved" = "approved"

export type LegalDocumentKey =
  | "terms"
  | "privacy"
  | "support"
  | "delete-account"
  | "billing-policy"
export type LegalSection = {
  title: string
  text: string
  contactEmail?: string
}
export type LegalDocument = {
  title: string
  description: string
  sections: LegalSection[]
}

export const LEGAL_DOCUMENTS: Record<LegalDocumentKey, LegalDocument> = {
  terms: {
    title: "Terms of Service",
    description: "EwaTrade platform terms for merchants, staff and customers.",
    sections: [
      {
        title: "The platform and your business",
        text: "EwaTrade is operated by ZEROES AND ONE TECH HUB NIG LIMITED (RC 9264386), incorporated on 31 January 2026. Its CAC status report dated 1 February 2026 lists the registered address as 10 Old Jebba Road, Ilorin, Kwara State, Nigeria. EwaTrade provides software for catalog, inventory, orders, customer communications and service operations. A merchant is responsible for its business identity, authority to trade, catalog accuracy, prices, stock, fulfilment and staff permissions. EwaTrade platform terms are separate from each seller’s customer sale or service agreement.",
      },
      {
        title: "Accounts and access",
        text: "You must be at least 13 to create an EwaTrade account. Use accurate account information and only act for a business you are authorized to represent. A Store may be created by an eligible account holder aged 13 or older, but creating a Store does not itself establish a registered business or eligibility for payment services. You are responsible for the rules that apply to your business, contracts, staff, products and payments; a payment provider may require an adult account holder. Protect your sign-in credentials and report unauthorized access. Staff access is limited by the business's assigned permissions. Leaving a business, deleting a personal account and closing a business workspace are different actions. Free-form Store chat is available only to signed-in account holders who declare that they are 18 or older. The same requirement applies to staff sending free-form replies, and those replies require an active adult account conversation. Guests, accounts with no age declaration and accounts declaring an age under 18 cannot send free-form Store chat. Eligible account holders may continue to browse catalogs and use permitted account and structured transaction features. Conversation history, reporting, blocking and Support remain available under their access controls. An age range is a declaration; EwaTrade does not describe it as identity verification. Contact Support if a saved age range needs correction.",
      },
      {
        title: "Customers and sellers",
        text: "Before accepting an order or booking, the seller must explain its identity and contact details, delivery or pickup costs and timing, cancellation, returns, refunds and any appointment or no-show terms. Raise fulfilment and product complaints with that seller; raise platform access and privacy issues with EwaTrade.",
      },
      {
        title: "Acceptable use",
        text: "Do not use EwaTrade for unlawful or prohibited goods, fraud, spam, unauthorized access, threats, harassment, bullying, hateful content, sexual exploitation, content that endangers children, or material that infringes another person's rights. Do not submit explicit sexual content or another person's private information without lawful authority. Report abusive messages or content through the available conversation controls or support channel.",
      },
      {
        title: "Material you submit",
        text: "You retain the rights you have in catalog images, descriptions, Store messages, attachments and other material you submit. Submit only material you own or are authorized to use and license in every country where you make it available through EwaTrade. A Store operator is responsible for material submitted by its authorized staff and must respect supplier, stock-image, brand and other third-party restrictions. You grant ZEROES AND ONE TECH HUB NIG LIMITED a non-exclusive permission to host, copy, format, transmit, display and process that material only to operate the features you use, deliver it to authorized participants, provide support, enforce safety rules and meet applicable obligations. This permission does not make private conversations public or authorize unrelated advertising or sale of your material. You may ask for correction or removal of material you control through the published support channel. We may restrict or remove material following a rights, abuse or safety report and ask for evidence of your authority. Limited records may remain under the effective Privacy Notice and approved retention policy.",
      },
      {
        title: "AI-generated catalog images",
        text: "When you create a catalog image with EwaTrade's AI image feature, that generated image joins a shared library. EwaTrade may suggest it to other merchants and let them add a copy to their own catalog items. To match suggestions, EwaTrade keeps the generated image with the item name, description and category you entered, and may send those details to an AI provider together with the details of other merchants' items. Other merchants see only the image; your business name, Store and the optional note you add to a request are not shown to them. Images you upload, and AI refinements of an image you uploaded, are not added to the shared library. Do not put private or confidential information in an item name, description or category used to create an AI image. You may use a suggested image you add in your catalog in the same way as an image you generated.",
      },
      {
        title: "Pharmacy and prescriptions",
        text: "A pharmacy remains responsible for licensing, prescription review, professional decisions and lawful supply. Software or OCR output is not clinical advice or authorization to dispense. Regulated processing requires the applicable notices, access controls and operating approvals.",
      },
      {
        title: "Eligibility, account controls and disputes",
        text: "An account may be used only by a person who can lawfully use the service and, when acting for a business, has that business's authority. A merchant is responsible for its own customer sales, professional services and staff actions. We may restrict access when reasonably needed to address suspected misuse, security incidents, legal obligations or a material breach of these Terms, and will provide an appropriate way to contact us about the decision. You may stop using your personal account or request deletion through the published account process. Closing a business workspace and ending a personal login have different effects on other users and records. Please contact EwaTrade support about a platform dispute; transaction, fulfilment and professional-service disputes should first be raised with the seller or licensed provider identified in the transaction.",
      },
    ],
  },
  privacy: {
    title: "Privacy Notice",
    description:
      "How EwaTrade account, business and customer information is handled.",
    sections: [
      {
        title: "Account and operational information",
        text: "EwaTrade processes account identifiers and contact details, authentication and session records, business membership and permissions, catalog and inventory information, orders, payment references and service records. Customer conversations can contain messages, attachments and request details. Optional device permissions depend on the features you use.",
      },
      {
        title: "Age eligibility",
        text: "EwaTrade asks for an age range for account and supported customer-entry features. The choices distinguish ages 13–15, 16–17 and 18 or older. We record the chosen range and declaration time, rather than a date of birth. People under 13 cannot create an account. Free-form Store chat requires a signed-in account declaring age 18 or older; Guest and younger accounts cannot use it. Existing permitted browsing, structured request, history, reporting and Support features have separate access controls. Contact the privacy address if you believe a person under 13 provided personal information or if a stored age range needs correction.",
      },
      {
        title: "Text safety screening",
        text: "When text safety screening is enabled, EwaTrade sends the submitted text to OpenAI's moderation API to check for abuse and safety concerns before accepting it. The text adapter sends the text and the selected moderation model; it does not add your account ID or profile details. Text you submit may itself contain personal information. This screening also applies to supported catalog and structured request text, not only chat. Screening failures pause the affected write rather than treating unchecked text as safe. Authorized human operators handle reports through the published Support channel.\n OpenAI currently documents no training use, abuse-monitoring retention or application-state retention for its moderation endpoint. This endpoint-specific policy is not a promise that EwaTrade's own conversation and business records are erased, and does not describe other AI features or providers. EwaTrade does not claim organization-wide Zero Data Retention. Provider processing may take place outside Nigeria; contact the published privacy address for the applicable provider and transfer details. Photos, audio and documents follow their separate feature controls and are not made safe by text screening.",
      },
      {
        title: "Who is responsible",
        text: "ZEROES AND ONE TECH HUB NIG LIMITED operates EwaTrade and determines how personal information is used to create and secure platform accounts, provide support and administer the software. A merchant determines the purposes of its own customer sales and service records; a licensed pharmacy determines its professional handling of prescription and clinical records. EwaTrade supplies software and acts on their instructions for those business records where the applicable agreement makes it their processor. For a request about your platform account, use the published EwaTrade privacy contact. For a request about a seller's transaction or a pharmacy's clinical decision, contact that business; EwaTrade will help route a request we receive to the responsible party where appropriate.",
      },
      {
        title: "Purposes and providers",
        text: "We use account and business information to authenticate users, run the merchant workspace, process requested transactions and communications, prevent abuse, provide support and meet applicable obligations. We share the information needed for each task with the service providers used for hosting and databases, email, payments and sign-in, private media, messaging and operational diagnostics. If you buy an EwaTrade software plan in the mobile app, Apple (App Store) or Google (Google Play) processes the payment. EwaTrade receives purchase and subscription status details from the store, such as the product, order or transaction identifier and renewal state, to verify the purchase and apply the plan to your account. EwaTrade does not receive your card details from the store. A pharmacy's prescription workflow may use additional approved processing services, including OCR, only when that workflow is enabled and the pharmacy's notices and controls apply. We do not treat acceptance of this notice as consent to optional marketing or clinical processing. The provider and location details for the active service are available through the published privacy contact.",
      },
      {
        title: "Sensitive information",
        text: "Prescription and pharmacy requests may include health information. Access must follow the pharmacy’s authority and workflow. OCR or AI processing, when enabled, requires specific disclosure and human review. Do not send prescriptions, payment credentials or identity documents in a general support request.",
      },
      {
        title: "Your choices and requests",
        text: "You may request access, correction, export or deletion of your personal information. Account deletion differs from closing a merchant workspace and from deleting an individual conversation. Requests require proportionate identity verification. A privacy notice is information about processing; it is not blanket consent for optional marketing or sensitive-data uses.",
      },
      {
        title: "Retention and deletion",
        text: "We keep personal information only for the purpose and period applicable to its category. Account access and device credentials are handled separately from a merchant's transaction history or a pharmacy's regulated clinical record. When you request deletion, we verify the request, remove or de-identify information that no longer needs to be kept, and explain any categories retained for a documented legal, safety, security or dispute reason. Access to retained information is restricted. We also instruct relevant service providers where required and account for backup expiry. A request receipt confirms that we received your request; it does not mean deletion has finished. We will send an outcome through the verified contact channel when processing is complete.",
      },
    ],
  },
  support: {
    title: "Support and contact",
    description:
      "Help with EwaTrade accounts, software billing and merchant transactions.",
    sections: [
      {
        title: "Platform support",
        text: "For general account access, software billing or abuse concerns, email the EwaTrade support address below. Include a short description and any error reference. Never send passwords, one-time codes, full card details or prescription documents.",
        contactEmail: "support@ewatrade.com",
      },
      {
        title: "Merchant support",
        text: "For an order, delivery, pickup, refund or appointment, contact the seller shown in your transaction. The seller’s policies govern those services. For platform access or abuse concerns, use EwaTrade general support. A monitored privacy and deletion request channel must be confirmed before launch.",
      },
      {
        title: "Privacy and account requests",
        text: "For an EwaTrade account, privacy or account-deletion issue, use the privacy contact shown on this page or the account-deletion request form. Include the email associated with the account and enough context to identify the request; we may ask you to verify control of that address before changing or disclosing account information. Please do not send a password, one-time code, full payment-card information or prescription document by email. For an order or clinical-service question, contact the seller or licensed pharmacy shown in that request.",
        contactEmail: "support@ewatrade.com",
      },
    ],
  },
  "delete-account": {
    title: "Delete your EwaTrade account",
    description:
      "Account-wide deletion, identity verification and business records.",
    sections: [
      {
        title: "What account deletion means",
        text: "Request deletion of your EwaTrade login and associated personal information across the platform. This is different from leaving one business, closing a business workspace or deleting a single conversation. A submitted request is not confirmation that erasure has completed.",
      },
      {
        title: "Business owners and staff",
        text: "A business owner may need to transfer responsibility for a workspace before account access is removed. Other staff, customers and their records must remain protected. Necessary business records must be reviewed separately from personal profile, sessions and device credentials.",
      },
      {
        title: "Verification and outcome",
        text: "The request process must verify your authority, track each relevant system and processor, revoke account access and provide an outcome explaining erased data and any retained categories and reasons. People unable to sign in must have an external request route.",
      },
      {
        title: "Submit and track a request",
        text: "You can start an account-deletion request in the EwaTrade app or on this page, including when you can no longer sign in. We verify the request using the account's contact channel and may need to resolve business ownership or regulated-record obligations before finishing. We will tell you the request status and send a result explaining which categories were deleted or de-identified and which were retained, with the reason. Deleting your EwaTrade login does not cancel a software subscription billed by Apple or Google; cancel it in your App Store or Google Play subscription settings. You can still request account deletion without waiting for its term to end.",
      },
    ],
  },
  "billing-policy": {
    title: "Software billing policy",
    description:
      "Website software subscriptions, mobile plans and separate merchant transaction payments.",
    sections: [
      {
        title: "Separate types of payment",
        text: "The EwaTrade mobile app is free to download. A business owner can pay for a paid EwaTrade software plan (Starter, Growth or Pro) on the EwaTrade website by card through our payment provider, Paystack, or in the EwaTrade mobile app through the Apple App Store or Google Play. Payments to merchants for physical goods or services are separate transactions governed by the merchant’s sale, fulfilment and refund policies. Payment-provider charges may also be separate.",
      },
      {
        title: "Before purchase",
        text: "Before you buy a paid EwaTrade software plan, the website checkout or the app-store purchase screen shows the selected plan, price, currency, billing interval, applicable taxes, renewal terms, any introductory terms and how to cancel. Published pricing must match checkout and the resulting entitlement.",
      },
      {
        title: "Website software subscriptions",
        text: "Paid plans bought on the EwaTrade website are monthly subscriptions in Nigerian naira (NGN). The checkout shows the plan, price and billing interval before you pay. Your card is charged when you subscribe and then once a month on the same date until you cancel. A paid plan covers the number of businesses your plan allows; you choose which of your businesses it applies to on Plan and billing. If a renewal payment fails, your paid plan ends at the end of the period you have already paid for, and the business goes back to the plan it had before you paid (for new businesses, the Free plan). Your data stays in your account. Cancel at any time from Plan and billing, Manage subscription. Cancelling stops future charges; you keep the paid plan until the end of the period you already paid for. We do not give partial refunds for unused days. If you were charged in error, contact EwaTrade support within 14 days and we will review it. A refunded payment ends the plan it paid for. If we change a plan's price, we will tell you before your next renewal at the new price, and you can cancel before then.",
        contactEmail: "support@ewatrade.com",
      },
      {
        title: "Mobile software subscriptions",
        text: "In the mobile app, a business owner can buy Starter, Growth or Pro as a monthly subscription through the Apple App Store or Google Play. The store charges your store account when you subscribe and then each month until you cancel, at the price and in the currency the store shows for your country. EwaTrade verifies each purchase with the store before applying the plan. A paid plan covers the number of businesses your plan allows; you choose which of your businesses it applies to on Plan and billing. If a renewal payment fails, the store may keep the plan active for a short grace period while it retries; if the payment is not recovered, your paid plan ends and the business goes back to the plan it had before you paid (for new businesses, the Free plan). Your data stays in your account. Merchant payments for goods or services remain separate from a software plan.",
      },
      {
        title: "Renewals, cancellation and refunds",
        text: "For website subscriptions, see Website software subscriptions above. For a subscription bought in the mobile app, Apple or Google manages renewal, payment method and cancellation. Cancel in your App Store or Google Play subscription settings before the renewal date to stop the next charge; you keep the paid plan until the end of the period you already paid for. Refunds for app-store purchases go through that store's refund process, and a refunded or revoked purchase ends the plan it paid for. Cancellation of a software plan will not itself cancel an unrelated merchant order or close a business workspace. Contact EwaTrade support if your plan does not match a purchase. For a merchant order or service refund, contact the seller identified in that transaction.",
      },
    ],
  },
}
