/*
  Warnings:

  - A unique constraint covering the columns `[tenantId,id]` on the table `BankConnection` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "BankStatementDirection" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "BankStatementIdentityStrength" AS ENUM ('STABLE', 'PROVISIONAL');

-- CreateEnum
CREATE TYPE "ConnectedBankingPaymentStatus" AS ENUM ('CHECKING', 'VERIFIED', 'NEEDS_REVIEW', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ConnectedBankPayoutStatus" AS ENUM ('REVIEWED', 'APPROVED', 'SUBMITTING', 'PENDING', 'AWAITING_PROVIDER_AUTHORIZATION', 'UNKNOWN', 'SUCCEEDED_UNPOSTED', 'FAILED', 'REVERSED_UNPOSTED', 'BLOCKED');

-- CreateTable
CREATE TABLE "BankStatementSync" (
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectionVersion" INTEGER NOT NULL,
    "sourceFingerprint" CHAR(64) NOT NULL,
    "windowFrom" TIMESTAMP(3),
    "windowTo" TIMESTAMP(3),
    "providerCursor" VARCHAR(256),
    "completedThrough" TIMESTAMP(3),
    "leaseId" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),

    CONSTRAINT "BankStatementSync_pkey" PRIMARY KEY ("tenantId","connectionId")
);

-- CreateTable
CREATE TABLE "BankStatementEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectionVersion" INTEGER NOT NULL,
    "sourceFingerprint" CHAR(64) NOT NULL,
    "providerTransactionFingerprint" CHAR(64) NOT NULL,
    "providerReferenceFingerprint" CHAR(64),
    "identityStrength" "BankStatementIdentityStrength" NOT NULL,
    "direction" "BankStatementDirection" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currencyCode" CHAR(3) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "evidenceConflictAt" TIMESTAMP(3),

    CONSTRAINT "BankStatementEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectedBankingPayment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectionVersion" INTEGER NOT NULL,
    "collectionIntentId" TEXT NOT NULL,
    "provider" "ConnectedBankingProvider" NOT NULL,
    "environment" "ConnectedBankingEnvironment" NOT NULL,
    "providerSourceFingerprint" TEXT NOT NULL,
    "status" "ConnectedBankingPaymentStatus" NOT NULL DEFAULT 'CHECKING',
    "kudaPostingReference" VARCHAR(100),
    "monnifyTransactionReference" VARCHAR(160),
    "checkoutClaimedAt" TIMESTAMP(3),
    "lastCheckClaimedAt" TIMESTAMP(3),
    "reviewReason" VARCHAR(64),
    "observedEvidenceKey" CHAR(64),
    "observedAmountMinor" BIGINT,
    "observedPaidAt" TIMESTAMP(3),
    "evidenceKey" CHAR(64),
    "verifiedAmountMinor" INTEGER,
    "verifiedAt" TIMESTAMP(3),
    "orderPaymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConnectedBankingPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectedBankPayout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectionVersion" INTEGER NOT NULL,
    "sourceFingerprint" TEXT NOT NULL,
    "provider" "ConnectedBankingProvider" NOT NULL,
    "environment" "ConnectedBankingEnvironment" NOT NULL,
    "clientIntentId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,
    "reviewDigest" TEXT NOT NULL,
    "providerReference" TEXT NOT NULL,
    "bankCode" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountSuffix" TEXT NOT NULL,
    "destinationEnvelope" TEXT,
    "destinationKeyId" TEXT,
    "purpose" TEXT NOT NULL DEFAULT 'general_transfer',
    "currencyCode" TEXT NOT NULL DEFAULT 'NGN',
    "amountMinor" BIGINT NOT NULL,
    "feeLimitMinor" BIGINT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "ConnectedBankPayoutStatus" NOT NULL DEFAULT 'REVIEWED',
    "approvedByUserId" TEXT,
    "approvedSessionId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "dispatchDeadline" TIMESTAMP(3),
    "submissionClaimedAt" TIMESTAMP(3),
    "providerTransferRef" TEXT,
    "providerFeeMinor" BIGINT,
    "lastObservedAt" TIMESTAMP(3),
    "lastReconciliationAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "reversedAt" TIMESTAMP(3),
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConnectedBankPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankStatementEntry_tenantId_sourceFingerprint_occurredAt_id_idx" ON "BankStatementEntry"("tenantId", "sourceFingerprint", "occurredAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementEntry_tenantId_sourceFingerprint_providerTrans_key" ON "BankStatementEntry"("tenantId", "sourceFingerprint", "providerTransactionFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankingPayment_evidenceKey_key" ON "ConnectedBankingPayment"("evidenceKey");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankingPayment_orderPaymentId_key" ON "ConnectedBankingPayment"("orderPaymentId");

-- CreateIndex
CREATE INDEX "ConnectedBankingPayment_tenantId_connectionId_connectionVer_idx" ON "ConnectedBankingPayment"("tenantId", "connectionId", "connectionVersion");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankingPayment_tenantId_collectionIntentId_key" ON "ConnectedBankingPayment"("tenantId", "collectionIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankPayout_providerReference_key" ON "ConnectedBankPayout"("providerReference");

-- CreateIndex
CREATE INDEX "ConnectedBankPayout_tenantId_connectionId_createdAt_idx" ON "ConnectedBankPayout"("tenantId", "connectionId", "createdAt");

-- CreateIndex
CREATE INDEX "ConnectedBankPayout_tenantId_status_createdAt_idx" ON "ConnectedBankPayout"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ConnectedBankPayout_tenantId_sourceFingerprint_status_idx" ON "ConnectedBankPayout"("tenantId", "sourceFingerprint", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankPayout_tenantId_createdByUserId_clientIntentId_key" ON "ConnectedBankPayout"("tenantId", "createdByUserId", "clientIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "BankConnection_tenantId_id_key" ON "BankConnection"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "BankStatementSync" ADD CONSTRAINT "BankStatementSync_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "BankConnection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementEntry" ADD CONSTRAINT "BankStatementEntry_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "BankConnection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankingPayment" ADD CONSTRAINT "ConnectedBankingPayment_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "BankConnection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankingPayment" ADD CONSTRAINT "ConnectedBankingPayment_tenantId_collectionIntentId_fkey" FOREIGN KEY ("tenantId", "collectionIntentId") REFERENCES "CollectionIntent"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankingPayment" ADD CONSTRAINT "ConnectedBankingPayment_orderPaymentId_fkey" FOREIGN KEY ("orderPaymentId") REFERENCES "CommercialOrderPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankPayout" ADD CONSTRAINT "ConnectedBankPayout_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankPayout" ADD CONSTRAINT "ConnectedBankPayout_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "BankConnection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
