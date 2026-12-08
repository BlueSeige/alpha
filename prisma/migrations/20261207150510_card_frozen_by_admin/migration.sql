-- A card frozen by an administrator can only be unfrozen by an administrator.
ALTER TABLE "Card" ADD COLUMN "frozenByAdmin" BOOLEAN NOT NULL DEFAULT false;
