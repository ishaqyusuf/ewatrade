-- CreateEnum
CREATE TYPE "BusinessPushDeliveryStatus" AS ENUM ('SENT', 'FAILED', 'UNREGISTERED', 'SKIPPED');

-- CreateTable
CREATE TABLE "PhoneAlertPolicyCommand" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneAlertPolicyCommand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessPushDelivery" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "BusinessPushDeliveryStatus" NOT NULL,
    "skipReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMP(3),

    CONSTRAINT "BusinessPushDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneAlertPolicyCommand_revision_key" ON "PhoneAlertPolicyCommand"("revision");

-- CreateIndex
CREATE INDEX "BusinessPushDelivery_tenantId_createdAt_idx" ON "BusinessPushDelivery"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessPushDelivery_createdAt_idx" ON "BusinessPushDelivery"("createdAt");

-- CreateIndex
CREATE INDEX "BusinessPushDelivery_eventId_userId_idx" ON "BusinessPushDelivery"("eventId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessPushDelivery_eventId_tokenHash_key" ON "BusinessPushDelivery"("eventId", "tokenHash");

-- AddForeignKey
ALTER TABLE "BusinessPushDelivery" ADD CONSTRAINT "BusinessPushDelivery_tenantId_eventId_fkey" FOREIGN KEY ("tenantId", "eventId") REFERENCES "BusinessActivityEvent"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessPushDelivery" ADD CONSTRAINT "BusinessPushDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

