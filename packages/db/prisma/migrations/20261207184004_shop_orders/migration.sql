-- CreateEnum
CREATE TYPE "ShopOrderStatus" AS ENUM ('OPEN', 'SUBMITTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "ShopOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shopperUserId" TEXT NOT NULL,
    "status" "ShopOrderStatus" NOT NULL DEFAULT 'OPEN',
    "clientOrderId" TEXT,
    "currencyCode" TEXT NOT NULL,
    "tillTokenSalt" TEXT,
    "tillTokenHash" TEXT,
    "submittedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrderLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "clientLineId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "barcode" TEXT,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "unitName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceMinor" INTEGER,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrderCommand" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "commandId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopOrderCommand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_tillTokenHash_key" ON "ShopOrder"("tillTokenHash");

-- CreateIndex
CREATE INDEX "ShopOrder_tenantId_shopperUserId_createdAt_idx" ON "ShopOrder"("tenantId", "shopperUserId", "createdAt");

-- CreateIndex
CREATE INDEX "ShopOrder_tenantId_status_submittedAt_idx" ON "ShopOrder"("tenantId", "status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_id_tenantId_key" ON "ShopOrder"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_shopperUserId_clientOrderId_key" ON "ShopOrder"("shopperUserId", "clientOrderId");

-- CreateIndex
CREATE INDEX "ShopOrderLine_tenantId_offeringId_idx" ON "ShopOrderLine"("tenantId", "offeringId");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrderLine_orderId_clientLineId_key" ON "ShopOrderLine"("orderId", "clientLineId");

-- CreateIndex
CREATE INDEX "ShopOrderCommand_actorUserId_idx" ON "ShopOrderCommand"("actorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrderCommand_orderId_commandId_key" ON "ShopOrderCommand"("orderId", "commandId");

-- AddForeignKey
ALTER TABLE "ShopOrder" ADD CONSTRAINT "ShopOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrderLine" ADD CONSTRAINT "ShopOrderLine_orderId_tenantId_fkey" FOREIGN KEY ("orderId", "tenantId") REFERENCES "ShopOrder"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrderCommand" ADD CONSTRAINT "ShopOrderCommand_orderId_tenantId_fkey" FOREIGN KEY ("orderId", "tenantId") REFERENCES "ShopOrder"("id", "tenantId") ON DELETE CASCADE ON UPDATE CASCADE;
