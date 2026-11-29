-- AlterTable
ALTER TABLE "StorefrontOrderRequest" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "readyAt" TIMESTAMP(3),
ADD COLUMN     "readyByUserId" TEXT,
ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StorefrontServiceRequestContext" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "readyAt" TIMESTAMP(3),
ADD COLUMN     "readyByUserId" TEXT,
ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "BusinessPushDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabledAt" TIMESTAMP(3),

    CONSTRAINT "BusinessPushDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorefrontCustomerEmailSend" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" "StorefrontRequestKind" NOT NULL,
    "orderRequestId" TEXT,
    "serviceContextId" TEXT,
    "emailKind" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "provider" TEXT,
    "providerMessageId" TEXT,
    "error" TEXT,
    "sentByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorefrontCustomerEmailSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessPushDevice_token_key" ON "BusinessPushDevice"("token");

-- CreateIndex
CREATE INDEX "BusinessPushDevice_userId_idx" ON "BusinessPushDevice"("userId");

-- CreateIndex
CREATE INDEX "StorefrontCustomerEmailSend_orderRequestId_createdAt_idx" ON "StorefrontCustomerEmailSend"("orderRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "StorefrontCustomerEmailSend_serviceContextId_createdAt_idx" ON "StorefrontCustomerEmailSend"("serviceContextId", "createdAt");

-- AddForeignKey
ALTER TABLE "BusinessPushDevice" ADD CONSTRAINT "BusinessPushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorefrontCustomerEmailSend" ADD CONSTRAINT "StorefrontCustomerEmailSend_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorefrontCustomerEmailSend" ADD CONSTRAINT "StorefrontCustomerEmailSend_orderRequestId_fkey" FOREIGN KEY ("orderRequestId") REFERENCES "StorefrontOrderRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorefrontCustomerEmailSend" ADD CONSTRAINT "StorefrontCustomerEmailSend_serviceContextId_fkey" FOREIGN KEY ("serviceContextId") REFERENCES "StorefrontServiceRequestContext"("id") ON DELETE CASCADE ON UPDATE CASCADE;
