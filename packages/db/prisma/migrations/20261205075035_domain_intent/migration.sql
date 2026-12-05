-- CreateEnum
CREATE TYPE "DomainIntentSource" AS ENUM ('NEW_BUSINESS', 'EXISTING_BUSINESS');

-- CreateEnum
CREATE TYPE "DomainIntentStatus" AS ENUM ('UNCHECKED', 'AVAILABLE', 'TAKEN', 'AWAITING_PAYMENT', 'PAID', 'CANCELLED');

-- CreateTable
CREATE TABLE "DomainIntent" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "normalizedDomain" TEXT NOT NULL,
    "tld" TEXT NOT NULL,
    "source" "DomainIntentSource" NOT NULL,
    "status" "DomainIntentStatus" NOT NULL,
    "isPremium" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMP(3),
    "checkAttempts" INTEGER NOT NULL DEFAULT 0,
    "nextCheckAt" TIMESTAMP(3),
    "claimedByUserId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "tenantId" TEXT,
    "storeId" TEXT,
    "boundAt" TIMESTAMP(3),
    "domainOrderId" TEXT,
    "checkoutAttempt" INTEGER NOT NULL DEFAULT 0,
    "payLaterAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "ownerNotifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DomainIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DomainIntent_tokenHash_key" ON "DomainIntent"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "DomainIntent_domainOrderId_key" ON "DomainIntent"("domainOrderId");

-- CreateIndex
CREATE INDEX "DomainIntent_status_nextCheckAt_idx" ON "DomainIntent"("status", "nextCheckAt");

-- CreateIndex
CREATE INDEX "DomainIntent_claimedByUserId_tenantId_status_idx" ON "DomainIntent"("claimedByUserId", "tenantId", "status");

-- CreateIndex
CREATE INDEX "DomainIntent_tenantId_status_createdAt_idx" ON "DomainIntent"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DomainIntent_tenantId_normalizedDomain_idx" ON "DomainIntent"("tenantId", "normalizedDomain");

-- AddForeignKey
ALTER TABLE "DomainIntent" ADD CONSTRAINT "DomainIntent_claimedByUserId_fkey" FOREIGN KEY ("claimedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainIntent" ADD CONSTRAINT "DomainIntent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainIntent" ADD CONSTRAINT "DomainIntent_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainIntent" ADD CONSTRAINT "DomainIntent_domainOrderId_fkey" FOREIGN KEY ("domainOrderId") REFERENCES "DomainOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
