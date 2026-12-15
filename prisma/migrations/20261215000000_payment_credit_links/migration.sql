-- AlterTable
ALTER TABLE "CreditEntry" ADD COLUMN "sourcePaymentId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "creditEntryId" TEXT;

-- CreateIndex
CREATE INDEX "CreditEntry_sourcePaymentId_idx" ON "CreditEntry"("sourcePaymentId");

-- CreateIndex
CREATE INDEX "Payment_creditEntryId_idx" ON "Payment"("creditEntryId");

-- Backfill the explicit link for unallocated-payment credits created before it existed.
UPDATE "CreditEntry"
SET "sourcePaymentId" = substring("reason" from 'Unallocated payment received (.+)$')
WHERE "kind" = 'MONEY'
  AND "sourcePaymentId" IS NULL
  AND "reason" LIKE 'Unallocated payment received %';
