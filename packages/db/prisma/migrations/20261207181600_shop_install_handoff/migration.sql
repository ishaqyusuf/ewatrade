-- AlterTable
ALTER TABLE "ShoppingBusinessSetting" ADD COLUMN     "experiencesChangedAt" TIMESTAMP(3),
ADD COLUMN     "inStore" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "online" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ShopInstallHandoff" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "referrerTokenHash" TEXT NOT NULL,
    "clipboardCodeHash" TEXT NOT NULL,
    "networkHash" TEXT,
    "deviceHash" TEXT,
    "osVersionHash" TEXT,
    "platform" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopInstallHandoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopInstallHandoff_referrerTokenHash_key" ON "ShopInstallHandoff"("referrerTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ShopInstallHandoff_clipboardCodeHash_key" ON "ShopInstallHandoff"("clipboardCodeHash");

-- CreateIndex
CREATE INDEX "ShopInstallHandoff_networkHash_deviceHash_createdAt_idx" ON "ShopInstallHandoff"("networkHash", "deviceHash", "createdAt");

-- CreateIndex
CREATE INDEX "ShopInstallHandoff_expiresAt_idx" ON "ShopInstallHandoff"("expiresAt");

-- CreateIndex
CREATE INDEX "ShopInstallHandoff_tenantId_idx" ON "ShopInstallHandoff"("tenantId");

-- AddForeignKey
ALTER TABLE "ShopInstallHandoff" ADD CONSTRAINT "ShopInstallHandoff_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
