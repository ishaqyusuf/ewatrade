-- CreateEnum
CREATE TYPE "ConnectedBankingProvider" AS ENUM ('KUDA', 'MONNIFY');

-- CreateEnum
CREATE TYPE "ConnectedBankingEnvironment" AS ENUM ('TEST', 'LIVE');

-- CreateEnum
CREATE TYPE "BankConnectionStatus" AS ENUM ('PENDING_VERIFICATION', 'CONNECTED', 'FAILED', 'PAUSED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "ConnectedBankingSourceKind" AS ENUM ('MAIN_ACCOUNT', 'WALLET');

-- CreateTable
CREATE TABLE "BankConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" "ConnectedBankingProvider" NOT NULL,
    "environment" "ConnectedBankingEnvironment" NOT NULL,
    "status" "BankConnectionStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "sourceKind" "ConnectedBankingSourceKind" NOT NULL,
    "credentialEnvelope" TEXT,
    "credentialKeyId" TEXT,
    "connectionVersion" INTEGER NOT NULL DEFAULT 1,
    "accountName" TEXT,
    "accountNumberSuffix" TEXT,
    "bankName" TEXT,
    "providerSourceFingerprint" TEXT,
    "activeSlot" TEXT,
    "activeSourceSlot" TEXT,
    "lastAvailableMinor" BIGINT,
    "lastLedgerMinor" BIGINT,
    "lastWithdrawableMinor" BIGINT,
    "lastBalanceAt" TIMESTAMP(3),
    "lastVerifiedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "connectedByUserId" TEXT NOT NULL,
    "disconnectedAt" TIMESTAMP(3),
    "disconnectedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankConnectionSetup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" "ConnectedBankingProvider" NOT NULL,
    "completedSteps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notEligibleReason" VARCHAR(500),
    "notEligibleAt" TIMESTAMP(3),
    "updatedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankConnectionSetup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankConnection_activeSlot_key" ON "BankConnection"("activeSlot");

-- CreateIndex
CREATE UNIQUE INDEX "BankConnection_activeSourceSlot_key" ON "BankConnection"("activeSourceSlot");

-- CreateIndex
CREATE INDEX "BankConnection_tenantId_idx" ON "BankConnection"("tenantId");

-- CreateIndex
CREATE INDEX "BankConnection_tenantId_provider_environment_status_idx" ON "BankConnection"("tenantId", "provider", "environment", "status");

-- CreateIndex
CREATE INDEX "BankConnectionSetup_tenantId_idx" ON "BankConnectionSetup"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "BankConnectionSetup_tenantId_provider_key" ON "BankConnectionSetup"("tenantId", "provider");

-- AddForeignKey
ALTER TABLE "BankConnection" ADD CONSTRAINT "BankConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankConnectionSetup" ADD CONSTRAINT "BankConnectionSetup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
