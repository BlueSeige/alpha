-- Simulation mode: an administrator can close a trade at a price they enter. Postgres cannot use a new enum value in the
-- transaction that adds it, so this value has its own migration; the next one uses it in constraints.
ALTER TYPE "TradeCloseReason" ADD VALUE 'ADMIN_PRICE';
