CREATE TABLE "IdempotencyKey" (
    "id" TEXT NOT NULL,
    "centerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "IdempotencyKey_centerId_userId_scope_key_key" ON "IdempotencyKey"("centerId", "userId", "scope", "key");
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");

ALTER TABLE "MessageRecipient" ADD COLUMN "providerMessageId" TEXT;
ALTER TABLE "MessageRecipient" ADD COLUMN "bounceReason" TEXT;
CREATE INDEX "MessageRecipient_providerMessageId_idx" ON "MessageRecipient"("providerMessageId");
