-- Unified admin closes: any account can be closed at the live price, at a price the admin enters, or with a result the
-- admin enters. None of them is flagged simulated any more, so the flag no longer tracks the close reason; it stays a
-- plain marker with its default. Existing rows keep whatever they hold.
ALTER TABLE "Trade" DROP CONSTRAINT "Trade_simulated_only_admin_result";