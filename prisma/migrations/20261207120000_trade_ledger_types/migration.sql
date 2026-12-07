-- New ledger entry types for trading and convert. Added in their own migration: a new enum value cannot be used
-- in the transaction that adds it, and nothing here uses them.
ALTER TYPE "LedgerEntryType" ADD VALUE 'TRADE_OPEN';
ALTER TYPE "LedgerEntryType" ADD VALUE 'TRADE_CLOSE';
ALTER TYPE "LedgerEntryType" ADD VALUE 'SWAP';
