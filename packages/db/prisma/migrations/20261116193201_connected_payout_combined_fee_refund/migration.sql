/*
  Warnings:

  - A unique constraint covering the columns `[combinedFeeRefundJournalId]` on the table `ConnectedPayoutFinanceCorrection` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[bookId,combinedFeeRefundJournalId]` on the table `ConnectedPayoutFinanceCorrection` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "ConnectedPayoutFinanceCorrection" ADD COLUMN     "combinedFeeRefundJournalId" TEXT,
ADD COLUMN     "combinedFeeRefundMinor" BIGINT;

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_combinedFeeRefundJournalId_key" ON "ConnectedPayoutFinanceCorrection"("combinedFeeRefundJournalId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectedPayoutFinanceCorrection_combined_fee_journal_key" ON "ConnectedPayoutFinanceCorrection"("bookId", "combinedFeeRefundJournalId");

-- AddForeignKey
ALTER TABLE "ConnectedPayoutFinanceCorrection" ADD CONSTRAINT "ConnectedPayoutFinanceCorrection_bookId_combinedFeeRefundJ_fkey" FOREIGN KEY ("bookId", "combinedFeeRefundJournalId") REFERENCES "FinanceJournalEntry"("bookId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
