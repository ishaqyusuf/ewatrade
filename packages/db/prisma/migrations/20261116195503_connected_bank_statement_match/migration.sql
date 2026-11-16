/*
  Warnings:

  - A unique constraint covering the columns `[tenantId,id,bookId]` on the table `ConnectedBankFinanceLink` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[bookId,accountId,id]` on the table `FinanceJournalLine` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateTable
CREATE TABLE "ConnectedBankStatementMatch" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "statementEntryId" TEXT NOT NULL,
    "sourceLinkId" TEXT NOT NULL,
    "sourceLinkRevision" INTEGER NOT NULL,
    "bookId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL,
    "journalLineId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectedBankStatementMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankStatementMatch_statementEntryId_key" ON "ConnectedBankStatementMatch"("statementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankStatementMatch_journalLineId_key" ON "ConnectedBankStatementMatch"("journalLineId");

-- CreateIndex
CREATE INDEX "ConnectedBankStatementMatch_tenantId_sourceLinkId_idx" ON "ConnectedBankStatementMatch"("tenantId", "sourceLinkId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankStatementMatch_tenantId_statementEntryId_key" ON "ConnectedBankStatementMatch"("tenantId", "statementEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankStatementMatch_book_bank_line_key" ON "ConnectedBankStatementMatch"("bookId", "bankAccountId", "journalLineId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedBankFinanceLink_tenant_id_book_key" ON "ConnectedBankFinanceLink"("tenantId", "id", "bookId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceJournalLine_bookId_accountId_id_key" ON "FinanceJournalLine"("bookId", "accountId", "id");

-- AddForeignKey
ALTER TABLE "ConnectedBankStatementMatch" ADD CONSTRAINT "ConnectedBankStatementMatch_tenantId_statementEntryId_fkey" FOREIGN KEY ("tenantId", "statementEntryId") REFERENCES "BankStatementEntry"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankStatementMatch" ADD CONSTRAINT "ConnectedBankStatementMatch_tenantId_sourceLinkId_bookId_fkey" FOREIGN KEY ("tenantId", "sourceLinkId", "bookId") REFERENCES "ConnectedBankFinanceLink"("tenantId", "id", "bookId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectedBankStatementMatch" ADD CONSTRAINT "ConnectedBankStatementMatch_bookId_bankAccountId_journalLi_fkey" FOREIGN KEY ("bookId", "bankAccountId", "journalLineId") REFERENCES "FinanceJournalLine"("bookId", "accountId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
