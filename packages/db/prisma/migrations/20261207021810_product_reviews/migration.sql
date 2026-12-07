-- CreateEnum
CREATE TYPE "ProductReviewSource" AS ENUM ('ONLINE_ORDER', 'SHOP_ORDER');

-- CreateEnum
CREATE TYPE "ProductReviewStatus" AS ENUM ('PUBLISHED', 'HIDDEN', 'REMOVED_BY_CUSTOMER');

-- CreateEnum
CREATE TYPE "ProductReviewHideReason" AS ENUM ('ABUSIVE', 'SPAM', 'PERSONAL_INFORMATION', 'NOT_ABOUT_PRODUCT', 'OTHER');

-- CreateEnum
CREATE TYPE "ProductReviewAuditAction" AS ENUM ('PUBLISHED', 'EDITED', 'REMOVED_BY_CUSTOMER', 'HIDDEN', 'UNHIDDEN', 'REPLIED', 'REPLY_EDITED', 'REPLY_REMOVED');

-- CreateTable
CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "source" "ProductReviewSource" NOT NULL,
    "sourceOrderRequestId" TEXT,
    "sourceCommercialOrderId" TEXT,
    "optionName" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "body" TEXT,
    "status" "ProductReviewStatus" NOT NULL DEFAULT 'PUBLISHED',
    "hiddenReason" "ProductReviewHideReason",
    "hiddenNote" TEXT,
    "hiddenByUserId" TEXT,
    "hiddenAt" TIMESTAMP(3),
    "merchantReply" TEXT,
    "merchantReplyByUserId" TEXT,
    "merchantRepliedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "clientOperationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReviewAuditEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "action" "ProductReviewAuditAction" NOT NULL,
    "actorUserId" TEXT,
    "actorCustomerId" TEXT,
    "hiddenReason" "ProductReviewHideReason",
    "beforeHash" TEXT,
    "afterHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductReviewAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductReviewSummary" (
    "tenantId" TEXT NOT NULL,
    "catalogItemId" TEXT NOT NULL,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "ratingSum" INTEGER NOT NULL DEFAULT 0,
    "star1" INTEGER NOT NULL DEFAULT 0,
    "star2" INTEGER NOT NULL DEFAULT 0,
    "star3" INTEGER NOT NULL DEFAULT 0,
    "star4" INTEGER NOT NULL DEFAULT 0,
    "star5" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReviewSummary_pkey" PRIMARY KEY ("tenantId","catalogItemId")
);

-- CreateIndex
CREATE INDEX "ProductReview_tenantId_catalogItemId_status_createdAt_idx" ON "ProductReview"("tenantId", "catalogItemId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProductReview_tenantId_status_createdAt_idx" ON "ProductReview"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProductReview_customerId_createdAt_idx" ON "ProductReview"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_tenantId_catalogItemId_customerId_key" ON "ProductReview"("tenantId", "catalogItemId", "customerId");

-- CreateIndex
CREATE INDEX "ProductReviewAuditEvent_reviewId_createdAt_idx" ON "ProductReviewAuditEvent"("reviewId", "createdAt");

-- CreateIndex
CREATE INDEX "ProductReviewAuditEvent_tenantId_action_createdAt_idx" ON "ProductReviewAuditEvent"("tenantId", "action", "createdAt");

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_tenantId_catalogItemId_fkey" FOREIGN KEY ("tenantId", "catalogItemId") REFERENCES "CatalogItem"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "StorefrontCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReviewAuditEvent" ADD CONSTRAINT "ProductReviewAuditEvent_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "ProductReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReviewSummary" ADD CONSTRAINT "ProductReviewSummary_tenantId_catalogItemId_fkey" FOREIGN KEY ("tenantId", "catalogItemId") REFERENCES "CatalogItem"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
