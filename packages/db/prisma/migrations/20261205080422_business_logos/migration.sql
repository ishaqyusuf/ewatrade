-- CreateEnum
CREATE TYPE "BusinessLogoSource" AS ENUM ('UPLOAD', 'AI');

-- CreateEnum
CREATE TYPE "BusinessLogoState" AS ENUM ('CANDIDATE', 'ACTIVE', 'RETIRED', 'REMOVED');

-- CreateEnum
CREATE TYPE "BusinessLogoRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "activeLogoId" TEXT;

-- CreateTable
CREATE TABLE "BusinessLogo" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "runId" TEXT,
    "source" "BusinessLogoSource" NOT NULL,
    "state" "BusinessLogoState" NOT NULL DEFAULT 'CANDIDATE',
    "storageProvider" TEXT NOT NULL,
    "assets" JSONB NOT NULL,
    "layout" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "backgroundColor" TEXT NOT NULL,
    "colors" TEXT[],
    "moderationResult" TEXT,
    "createdByUserId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessLogo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessLogoRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "kind" TEXT NOT NULL,
    "status" "BusinessLogoRunStatus" NOT NULL DEFAULT 'RUNNING',
    "request" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "quality" TEXT NOT NULL,
    "requestedCount" INTEGER NOT NULL,
    "deliveredCount" INTEGER NOT NULL DEFAULT 0,
    "usage" JSONB,
    "providerRequestIds" TEXT[],
    "errorCode" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "BusinessLogoRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessLogo_tenantId_state_createdAt_idx" ON "BusinessLogo"("tenantId", "state", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessLogo_runId_idx" ON "BusinessLogo"("runId");

-- CreateIndex
CREATE INDEX "BusinessLogoRun_tenantId_startedAt_idx" ON "BusinessLogoRun"("tenantId", "startedAt");

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_activeLogoId_fkey" FOREIGN KEY ("activeLogoId") REFERENCES "BusinessLogo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLogo" ADD CONSTRAINT "BusinessLogo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLogo" ADD CONSTRAINT "BusinessLogo_runId_fkey" FOREIGN KEY ("runId") REFERENCES "BusinessLogoRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLogoRun" ADD CONSTRAINT "BusinessLogoRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
