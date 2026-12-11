-- CreateEnum
CREATE TYPE "PreorderPaymentMode" AS ENUM ('PAY_TO_BOOK', 'VERIFY_THEN_PAY');

-- CreateEnum
CREATE TYPE "PreorderShippingMode" AS ENUM ('FIXED', 'LATER');

-- CreateEnum
CREATE TYPE "PreorderItemStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PreorderPlanKind" AS ENUM ('FULL', 'PLAN');

-- CreateEnum
CREATE TYPE "PreorderPlanValueMode" AS ENUM ('PERCENT', 'AMOUNT');

-- CreateEnum
CREATE TYPE "PreorderBookingStatus" AS ENUM ('HELD', 'AWAITING_APPROVAL', 'AWAITING_PAYMENT', 'ACTIVE', 'EXPIRED', 'CANCELLED', 'CONVERTED', 'REFUND_PENDING', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PreorderPaymentStatus" AS ENUM ('RESTRICTED', 'APPLIED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PreorderTransferReviewReason" AS ENUM ('UNMATCHED', 'LATE');

-- CreateEnum
CREATE TYPE "PreorderTransferReviewStatus" AS ENUM ('OPEN', 'ASSIGNED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "PreorderShipmentStage" AS ENUM ('IN_PRODUCTION', 'SHIPPED', 'ARRIVED');

-- CreateTable
CREATE TABLE "PreorderItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "shipmentLineId" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "minUnits" INTEGER,
    "maxUnits" INTEGER,
    "commitDeadline" TIMESTAMP(3) NOT NULL,
    "paymentMode" "PreorderPaymentMode" NOT NULL,
    "holdHours" INTEGER NOT NULL DEFAULT 24,
    "lowPlacesThreshold" INTEGER,
    "graceDays" INTEGER NOT NULL DEFAULT 3,
    "currencyCode" TEXT NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "shippingMode" "PreorderShippingMode" NOT NULL,
    "unitShippingMinor" BIGINT,
    "shippingDueAt" TIMESTAMP(3),
    "shippingCalculator" JSONB,
    "termsText" TEXT NOT NULL,
    "bankAccountId" TEXT,
    "status" "PreorderItemStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "currentPlanId" TEXT,
    "openedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreorderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreorderPaymentPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" "PreorderPlanKind" NOT NULL,
    "valueMode" "PreorderPlanValueMode" NOT NULL,
    "rows" JSONB NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreorderPaymentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreorderBooking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerEmail" TEXT,
    "storefrontCustomerId" TEXT,
    "customerId" TEXT,
    "quantity" INTEGER NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "unitShippingMinor" BIGINT,
    "shippingDueAt" TIMESTAMP(3),
    "termsText" TEXT NOT NULL,
    "termsAcceptedAt" TIMESTAMP(3) NOT NULL,
    "status" "PreorderBookingStatus" NOT NULL,
    "holdExpiresAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "cancelledBy" TEXT,
    "refundedAt" TIMESTAMP(3),
    "orderId" TEXT,
    "receiptTokenDigest" TEXT NOT NULL,
    "clientRequestId" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreorderBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreorderPayment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "ledgerAccountId" TEXT NOT NULL,
    "creditEntryId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "appliedMinor" BIGINT NOT NULL DEFAULT 0,
    "refundedMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "PreorderPaymentStatus" NOT NULL DEFAULT 'RESTRICTED',
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "clientCommandId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreorderPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreorderTransferReview" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "itemId" TEXT,
    "bookingId" TEXT,
    "reason" "PreorderTransferReviewReason" NOT NULL,
    "status" "PreorderTransferReviewStatus" NOT NULL DEFAULT 'OPEN',
    "amountMinor" BIGINT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "payerName" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "paymentId" TEXT,
    "clientCommandId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreorderTransferReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreorderShipmentUpdate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "stage" "PreorderShipmentStage" NOT NULL,
    "estimatedArrivalAt" TIMESTAMP(3),
    "note" TEXT,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreorderShipmentUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PreorderItem_tenantId_shipmentId_idx" ON "PreorderItem"("tenantId", "shipmentId");

-- CreateIndex
CREATE INDEX "PreorderItem_tenantId_storeId_catalogItemId_status_idx" ON "PreorderItem"("tenantId", "storeId", "catalogItemId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderItem_tenantId_id_key" ON "PreorderItem"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderItem_shipmentLineId_key" ON "PreorderItem"("shipmentLineId");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderPaymentPlan_itemId_version_key" ON "PreorderPaymentPlan"("itemId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderPaymentPlan_tenantId_id_key" ON "PreorderPaymentPlan"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderBooking_receiptTokenDigest_key" ON "PreorderBooking"("receiptTokenDigest");

-- CreateIndex
CREATE INDEX "PreorderBooking_itemId_status_idx" ON "PreorderBooking"("itemId", "status");

-- CreateIndex
CREATE INDEX "PreorderBooking_tenantId_customerPhone_createdAt_idx" ON "PreorderBooking"("tenantId", "customerPhone", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderBooking_tenantId_id_key" ON "PreorderBooking"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderBooking_tenantId_clientRequestId_key" ON "PreorderBooking"("tenantId", "clientRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderBooking_tenantId_reference_key" ON "PreorderBooking"("tenantId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderPayment_creditEntryId_key" ON "PreorderPayment"("creditEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderPayment_receiptId_key" ON "PreorderPayment"("receiptId");

-- CreateIndex
CREATE INDEX "PreorderPayment_bookingId_receivedAt_idx" ON "PreorderPayment"("bookingId", "receivedAt");

-- CreateIndex
CREATE INDEX "PreorderPayment_ledgerAccountId_status_idx" ON "PreorderPayment"("ledgerAccountId", "status");

-- CreateIndex
CREATE INDEX "PreorderPayment_tenantId_reference_idx" ON "PreorderPayment"("tenantId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderPayment_tenantId_clientCommandId_key" ON "PreorderPayment"("tenantId", "clientCommandId");

-- CreateIndex
CREATE INDEX "PreorderTransferReview_tenantId_storeId_status_createdAt_idx" ON "PreorderTransferReview"("tenantId", "storeId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PreorderTransferReview_tenantId_clientCommandId_key" ON "PreorderTransferReview"("tenantId", "clientCommandId");

-- CreateIndex
CREATE INDEX "PreorderShipmentUpdate_tenantId_shipmentId_createdAt_idx" ON "PreorderShipmentUpdate"("tenantId", "shipmentId", "createdAt");

-- AddForeignKey
ALTER TABLE "PreorderPaymentPlan" ADD CONSTRAINT "PreorderPaymentPlan_tenantId_itemId_fkey" FOREIGN KEY ("tenantId", "itemId") REFERENCES "PreorderItem"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreorderBooking" ADD CONSTRAINT "PreorderBooking_tenantId_itemId_fkey" FOREIGN KEY ("tenantId", "itemId") REFERENCES "PreorderItem"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreorderBooking" ADD CONSTRAINT "PreorderBooking_tenantId_planId_fkey" FOREIGN KEY ("tenantId", "planId") REFERENCES "PreorderPaymentPlan"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreorderPayment" ADD CONSTRAINT "PreorderPayment_tenantId_bookingId_fkey" FOREIGN KEY ("tenantId", "bookingId") REFERENCES "PreorderBooking"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

