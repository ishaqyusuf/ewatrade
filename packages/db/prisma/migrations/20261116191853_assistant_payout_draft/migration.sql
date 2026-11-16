-- CreateTable
CREATE TABLE "AssistantPayoutDraft" (
    "id" UUID NOT NULL,
    "conversationId" TEXT NOT NULL,
    "whatsAppBindingId" TEXT,
    "clientIntentId" VARCHAR(64) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "payee" VARCHAR(120),
    "purpose" VARCHAR(160),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantPayoutDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssistantPayoutDraft_clientIntentId_key" ON "AssistantPayoutDraft"("clientIntentId");

-- CreateIndex
CREATE INDEX "AssistantPayoutDraft_conversationId_expiresAt_idx" ON "AssistantPayoutDraft"("conversationId", "expiresAt");

-- CreateIndex
CREATE INDEX "AssistantPayoutDraft_whatsAppBindingId_idx" ON "AssistantPayoutDraft"("whatsAppBindingId");

-- AddForeignKey
ALTER TABLE "AssistantPayoutDraft" ADD CONSTRAINT "AssistantPayoutDraft_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AssistantConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantPayoutDraft" ADD CONSTRAINT "AssistantPayoutDraft_whatsAppBindingId_fkey" FOREIGN KEY ("whatsAppBindingId") REFERENCES "AssistantWhatsAppBinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
