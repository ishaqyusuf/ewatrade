-- CreateEnum
CREATE TYPE "ShoppingPriceSource" AS ENUM ('SHELF', 'RECEIPT', 'MANUAL');

-- CreateEnum
CREATE TYPE "ShoppingTripStatus" AS ENUM ('OPEN', 'AWAITING_RECEIPT', 'RECONCILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShoppingLinePriceSource" AS ENUM ('KNOWN', 'SHELF', 'RECEIPT', 'MISSING');

-- CreateEnum
CREATE TYPE "ShoppingCodeKind" AS ENUM ('SHOP', 'SHOPPING_ACCESS');

-- CreateEnum
CREATE TYPE "ShoppingCodeStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "ShoppingPhotoKind" AS ENUM ('PRODUCT', 'RECEIPT');

-- CreateEnum
CREATE TYPE "ShoppingPhotoUploadStatus" AS ENUM ('PENDING', 'AVAILABLE', 'REVOKED');

-- CreateEnum
CREATE TYPE "ShoppingTripEventKind" AS ENUM ('OPENED', 'FINISHED', 'RECONCILED', 'REOPENED', 'CANCELLED', 'LINE_CHANGED', 'RECEIPT_CHANGED');

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "shoppingTrips" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ShoppingBusinessSetting" (
    "tenantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "changedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingBusinessSetting_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "ShoppingMall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "locationText" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "createdByUserId" TEXT NOT NULL,
    "lastVisitedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingMall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingProduct" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "barcode" TEXT,
    "name" TEXT,
    "photoId" TEXT,
    "clientProductId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingPrice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "mallId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "priceMinor" INTEGER NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "source" "ShoppingPriceSource" NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "recordedByUserId" TEXT NOT NULL,
    "tripId" TEXT,
    "tripLineId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingTrip" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "mallId" TEXT NOT NULL,
    "shopperUserId" TEXT NOT NULL,
    "status" "ShoppingTripStatus" NOT NULL DEFAULT 'OPEN',
    "clientTripId" TEXT,
    "currencyCode" TEXT NOT NULL,
    "receiptTotalMinor" INTEGER,
    "receiptPhotoId" TEXT,
    "cartTotalMinor" INTEGER,
    "differenceMinor" INTEGER,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "reopenedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingTrip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingTripLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "clientLineId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" INTEGER,
    "priceSource" "ShoppingLinePriceSource" NOT NULL DEFAULT 'MISSING',
    "removedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingTripLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingTripCommand" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "commandId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingTripCommand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingTripEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "kind" "ShoppingTripEventKind" NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShoppingTripEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingPhoto" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" "ShoppingPhotoKind" NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "uploadStatus" "ShoppingPhotoUploadStatus" NOT NULL DEFAULT 'PENDING',
    "storagePath" TEXT,
    "storageProvider" TEXT,
    "storageStoreId" TEXT,
    "clientPhotoId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingCode" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" "ShoppingCodeKind" NOT NULL,
    "status" "ShoppingCodeStatus" NOT NULL DEFAULT 'ACTIVE',
    "tokenHash" TEXT NOT NULL,
    "tokenSalt" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "maxUses" INTEGER,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingCodeJoin" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "guest" BOOLEAN NOT NULL DEFAULT true,
    "guestUserId" TEXT,
    "installationId" TEXT,
    "membershipCreatedByCode" BOOLEAN NOT NULL DEFAULT true,
    "displayName" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastScanAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "securedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingCodeJoin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShoppingMall_tenantId_lastVisitedAt_idx" ON "ShoppingMall"("tenantId", "lastVisitedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingMall_id_tenantId_key" ON "ShoppingMall"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingMall_tenantId_nameKey_key" ON "ShoppingMall"("tenantId", "nameKey");

-- CreateIndex
CREATE INDEX "ShoppingProduct_tenantId_createdAt_idx" ON "ShoppingProduct"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingProduct_id_tenantId_key" ON "ShoppingProduct"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingProduct_tenantId_barcode_key" ON "ShoppingProduct"("tenantId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingProduct_tenantId_clientProductId_key" ON "ShoppingProduct"("tenantId", "clientProductId");

-- CreateIndex
CREATE INDEX "ShoppingPrice_tenantId_mallId_productId_observedAt_idx" ON "ShoppingPrice"("tenantId", "mallId", "productId", "observedAt");

-- CreateIndex
CREATE INDEX "ShoppingPrice_tenantId_productId_observedAt_idx" ON "ShoppingPrice"("tenantId", "productId", "observedAt");

-- CreateIndex
CREATE INDEX "ShoppingPrice_tripId_idx" ON "ShoppingPrice"("tripId");

-- CreateIndex
CREATE INDEX "ShoppingTrip_tenantId_status_startedAt_idx" ON "ShoppingTrip"("tenantId", "status", "startedAt");

-- CreateIndex
CREATE INDEX "ShoppingTrip_tenantId_shopperUserId_status_idx" ON "ShoppingTrip"("tenantId", "shopperUserId", "status");

-- CreateIndex
CREATE INDEX "ShoppingTrip_tenantId_mallId_startedAt_idx" ON "ShoppingTrip"("tenantId", "mallId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingTrip_id_tenantId_key" ON "ShoppingTrip"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingTrip_tenantId_clientTripId_key" ON "ShoppingTrip"("tenantId", "clientTripId");

-- CreateIndex
CREATE INDEX "ShoppingTripLine_tenantId_tripId_idx" ON "ShoppingTripLine"("tenantId", "tripId");

-- CreateIndex
CREATE INDEX "ShoppingTripLine_tenantId_productId_idx" ON "ShoppingTripLine"("tenantId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingTripLine_tripId_clientLineId_key" ON "ShoppingTripLine"("tripId", "clientLineId");

-- CreateIndex
CREATE INDEX "ShoppingTripCommand_tripId_createdAt_idx" ON "ShoppingTripCommand"("tripId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingTripCommand_tenantId_commandId_key" ON "ShoppingTripCommand"("tenantId", "commandId");

-- CreateIndex
CREATE INDEX "ShoppingTripEvent_tripId_createdAt_idx" ON "ShoppingTripEvent"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "ShoppingPhoto_tenantId_uploadStatus_idx" ON "ShoppingPhoto"("tenantId", "uploadStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingPhoto_tenantId_clientPhotoId_key" ON "ShoppingPhoto"("tenantId", "clientPhotoId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingCode_tokenHash_key" ON "ShoppingCode"("tokenHash");

-- CreateIndex
CREATE INDEX "ShoppingCode_tenantId_kind_status_idx" ON "ShoppingCode"("tenantId", "kind", "status");

-- CreateIndex
CREATE INDEX "ShoppingCodeJoin_tenantId_joinedAt_idx" ON "ShoppingCodeJoin"("tenantId", "joinedAt");

-- CreateIndex
CREATE INDEX "ShoppingCodeJoin_userId_idx" ON "ShoppingCodeJoin"("userId");

-- CreateIndex
CREATE INDEX "ShoppingCodeJoin_codeId_installationId_idx" ON "ShoppingCodeJoin"("codeId", "installationId");

-- CreateIndex
CREATE UNIQUE INDEX "ShoppingCodeJoin_codeId_userId_key" ON "ShoppingCodeJoin"("codeId", "userId");

-- AddForeignKey
ALTER TABLE "ShoppingBusinessSetting" ADD CONSTRAINT "ShoppingBusinessSetting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingMall" ADD CONSTRAINT "ShoppingMall_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingProduct" ADD CONSTRAINT "ShoppingProduct_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingProduct" ADD CONSTRAINT "ShoppingProduct_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "ShoppingPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingPrice" ADD CONSTRAINT "ShoppingPrice_mallId_tenantId_fkey" FOREIGN KEY ("mallId", "tenantId") REFERENCES "ShoppingMall"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingPrice" ADD CONSTRAINT "ShoppingPrice_productId_tenantId_fkey" FOREIGN KEY ("productId", "tenantId") REFERENCES "ShoppingProduct"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTrip" ADD CONSTRAINT "ShoppingTrip_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTrip" ADD CONSTRAINT "ShoppingTrip_mallId_tenantId_fkey" FOREIGN KEY ("mallId", "tenantId") REFERENCES "ShoppingMall"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTrip" ADD CONSTRAINT "ShoppingTrip_receiptPhotoId_fkey" FOREIGN KEY ("receiptPhotoId") REFERENCES "ShoppingPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTripLine" ADD CONSTRAINT "ShoppingTripLine_tripId_tenantId_fkey" FOREIGN KEY ("tripId", "tenantId") REFERENCES "ShoppingTrip"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTripLine" ADD CONSTRAINT "ShoppingTripLine_productId_tenantId_fkey" FOREIGN KEY ("productId", "tenantId") REFERENCES "ShoppingProduct"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTripCommand" ADD CONSTRAINT "ShoppingTripCommand_tripId_tenantId_fkey" FOREIGN KEY ("tripId", "tenantId") REFERENCES "ShoppingTrip"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingTripEvent" ADD CONSTRAINT "ShoppingTripEvent_tripId_tenantId_fkey" FOREIGN KEY ("tripId", "tenantId") REFERENCES "ShoppingTrip"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingPhoto" ADD CONSTRAINT "ShoppingPhoto_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingCode" ADD CONSTRAINT "ShoppingCode_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingCodeJoin" ADD CONSTRAINT "ShoppingCodeJoin_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "ShoppingCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
