-- New ledger entry types and the PRIME plan for stages 5-10. Added in their own migration: a new enum value cannot be
-- used in the transaction that adds it, and nothing here uses them.
ALTER TYPE "LedgerEntryType" ADD VALUE 'SUBSCRIPTION';
ALTER TYPE "LedgerEntryType" ADD VALUE 'REFERRAL_COMMISSION';
ALTER TYPE "LedgerEntryType" ADD VALUE 'SIGNAL_PURCHASE';
ALTER TYPE "LedgerEntryType" ADD VALUE 'VAULT_LOCK';
ALTER TYPE "LedgerEntryType" ADD VALUE 'VAULT_UNLOCK';
ALTER TYPE "LedgerEntryType" ADD VALUE 'EARN_OPEN';
ALTER TYPE "LedgerEntryType" ADD VALUE 'EARN_CLOSE';
ALTER TYPE "Plan" ADD VALUE 'PRIME';
