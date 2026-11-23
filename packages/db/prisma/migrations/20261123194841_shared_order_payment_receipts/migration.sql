-- AlterTable
ALTER TABLE "CommercialOrderActivity" ADD COLUMN     "paymentId" TEXT;

-- CreateIndex
CREATE INDEX "CommercialOrderActivity_paymentId_idx" ON "CommercialOrderActivity"("paymentId");

-- AddForeignKey
ALTER TABLE "CommercialOrderActivity" ADD CONSTRAINT "CommercialOrderActivity_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "CommercialOrderPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
