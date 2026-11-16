/*
  Warnings:

  - A unique constraint covering the columns `[tenantId,id]` on the table `BankStatementEntry` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[tenantId,id]` on the table `ConnectedBankPayout` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "ConnectedPayoutFinanceCorrectionKind" AS ENUM ('PRINCIPAL_RETURN', 'FEE_REFUND');

-- AlterTable
ALTER TABLE "BankStatementEntry" ADD COLUMN     "annotationUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "annotationUpdatedByUserId" TEXT,
ADD COLUMN     "purpose" VARCHAR(200),
ADD COLUMN     "reviewedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ConnectedBankPayout" ADD COLUMN     "financeConfirmedFeeAt" TIMESTAMP(3),
ADD COLUMN     "financeConfirmedFeeMinor" BIGINT,
ADD COLUMN     "financeInstruction" JSONB;

-- CreateTable
CREATE TABLE "ConnectedBankFinanceLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "connectionVersion" INTEGER NOT NULL,
    "provider" "ConnectedBankingProvider" NOT NULL,
    "environment" "ConnectedBankingEnvironment" NOT NULL,
    "sourceFingerprint" CHAR(64) NOT NULL,
    "bookId" TEXT NOT NULL,
    "bankAccountId" TEXT,
    "activeAccountKey" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConnectedBankFinanceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectedPayoutFinancePosting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "payoutId" TEXT NOT NULL,
    "sourceLinkId" TEXT NOT NULL,
    "sourceLinkRevision" INTEGER NOT NULL,
    "bookId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "principalAccountId" TEXT NOT NULL,
    "feeAccountId" TEXT,
    "principalJournalId" TEXT NOT NULL,
    "feeJournalId" TEXT,
    "principalStatementEntryId" TEXT NOT NULL,
    "feeStatementEntryId" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "feeMinor" BIGINT,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "evidenceObservedAt" TIMESTAMP(3) NOT NULL,
    "reviewedDigest" CHAR(64) NOT NULL,
    "feeEffectiveAt" TIMESTAMP(3),
    "feeEvidenceObservedAt" TIMESTAMP(3),
    "feeReviewedDigest" CHAR(64),
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectedPayoutFinancePosting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectedPayoutFinanceCorrection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "postingId" TEXT NOT NULL,
    "kind" "ConnectedPayoutFinanceCorrectionKind" NOT NULL,
    "statementEntryId" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "reviewedDigest" CHAR(64) NOT NULL,
    "reason" VARCHAR(400) NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectedPayoutFinanceCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankFinanceLink_activeAccountKey_key" ON "ConnectedBankFinanceLink"("activeAccountKey");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankFinanceLink_tenantId_id_key" ON "ConnectedBankFinanceLink"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankFinanceLink_source_key" ON "ConnectedBankFinanceLink"("tenantId", "provider", "environment", "sourceFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_payoutId_key" ON "ConnectedPayoutFinancePosting"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_principalJournalId_key" ON "ConnectedPayoutFinancePosting"("principalJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_feeJournalId_key" ON "ConnectedPayoutFinancePosting"("feeJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_principalStatementEntryId_key" ON "ConnectedPayoutFinancePosting"("principalStatementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_feeStatementEntryId_key" ON "ConnectedPayoutFinancePosting"("feeStatementEntryId");

-- CreateIndex
CREATE INDEX "ConnectedPayoutFinancePosting_tenantId_bookId_createdAt_idx" ON "ConnectedPayoutFinancePosting"("tenantId", "bookId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_tenantId_id_key" ON "ConnectedPayoutFinancePosting"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_tenantId_payoutId_key" ON "ConnectedPayoutFinancePosting"("tenantId", "payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_bookId_principalJournalId_key" ON "ConnectedPayoutFinancePosting"("bookId", "principalJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_bookId_feeJournalId_key" ON "ConnectedPayoutFinancePosting"("bookId", "feeJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_principal_debit_key" ON "ConnectedPayoutFinancePosting"("tenantId", "principalStatementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinancePosting_fee_debit_key" ON "ConnectedPayoutFinancePosting"("tenantId", "feeStatementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_statementEntryId_key" ON "ConnectedPayoutFinanceCorrection"("statementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_journalId_key" ON "ConnectedPayoutFinanceCorrection"("journalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_postingId_kind_key" ON "ConnectedPayoutFinanceCorrection"("postingId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_credit_key" ON "ConnectedPayoutFinanceCorrection"("tenantId", "statementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_bookId_journalId_key" ON "ConnectedPayoutFinanceCorrection"("bookId", "journalId");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementEntry_tenantId_id_key" ON "BankStatementEntry"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankPayout_tenantId_id_key" ON "ConnectedBankPayout"("tenantId", "id");

-- AddForeignKey
ALTER TABLE "ConnectedBankFinanceLink" ADD CONSTRAINT "ConnectedBankFinanceLink_tenantId_connectionId_fkey" FOREIGN KEY ("tenantId", "connectionId") REFERENCES "BankConnection"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankFinanceLink" ADD CONSTRAINT "ConnectedBankFinanceLink_tenantId_bookId_fkey" FOREIGN KEY ("tenantId", "bookId") REFERENCES "FinanceBook"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankFinanceLink" ADD CONSTRAINT "ConnectedBankFinanceLink_bookId_bankAccountId_fkey" FOREIGN KEY ("bookId", "bankAccountId") REFERENCES "FinanceAccount"("bookId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_tenantId_payoutId_fkey" FOREIGN KEY ("tenantId", "payoutId") REFERENCES "ConnectedBankPayout"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_tenantId_sourceLinkId_fkey" FOREIGN KEY ("tenantId", "sourceLinkId") REFERENCES "ConnectedBankFinanceLink"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_bookId_principalJournalId_fkey" FOREIGN KEY ("bookId", "principalJournalId") REFERENCES "FinanceJournalEntry"("bookId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_bookId_feeJournalId_fkey" FOREIGN KEY ("bookId", "feeJournalId") REFERENCES "FinanceJournalEntry"("bookId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_tenantId_principalStatementE_fkey" FOREIGN KEY ("tenantId", "principalStatementEntryId") REFERENCES "BankStatementEntry"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinancePosting" ADD CONSTRAINT "ConnectedPayoutFinancePosting_tenantId_feeStatementEntryId_fkey" FOREIGN KEY ("tenantId", "feeStatementEntryId") REFERENCES "BankStatementEntry"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinanceCorrection" ADD CONSTRAINT "ConnectedPayoutFinanceCorrection_tenantId_postingId_fkey" FOREIGN KEY ("tenantId", "postingId") REFERENCES "ConnectedPayoutFinancePosting"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinanceCorrection" ADD CONSTRAINT "ConnectedPayoutFinanceCorrection_tenantId_statementEntryId_fkey" FOREIGN KEY ("tenantId", "statementEntryId") REFERENCES "BankStatementEntry"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinanceCorrection" ADD CONSTRAINT "ConnectedPayoutFinanceCorrection_bookId_journalId_fkey" FOREIGN KEY ("bookId", "journalId") REFERENCES "FinanceJournalEntry"("bookId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
