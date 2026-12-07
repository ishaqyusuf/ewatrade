-- CreateEnum
CREATE TYPE "ShopFollowSource" AS ENUM ('SCAN', 'HANDOFF', 'WEB', 'ORDER');

-- CreateTable
CREATE TABLE "ShopFollow" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" "ShopFollowSource" NOT NULL,
    "followedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOpenedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopFollow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShopFollow_userId_lastOpenedAt_idx" ON "ShopFollow"("userId", "lastOpenedAt");

-- CreateIndex
CREATE INDEX "ShopFollow_tenantId_followedAt_idx" ON "ShopFollow"("tenantId", "followedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShopFollow_userId_tenantId_key" ON "ShopFollow"("userId", "tenantId");

-- AddForeignKey
ALTER TABLE "ShopFollow" ADD CONSTRAINT "ShopFollow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
