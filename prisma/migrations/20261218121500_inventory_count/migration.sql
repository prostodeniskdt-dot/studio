-- Safe to apply again when Prisma records a migration already run by a PaaS instance.
DO $inventory$
BEGIN
  PERFORM pg_advisory_xact_lock(20261218, 121500);
  PERFORM set_config('lock_timeout', '5s', true);

  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"InventoryLine"'::regclass
                 AND attname = 'counted' AND NOT attisdropped) THEN
    ALTER TABLE "InventoryLine" ADD COLUMN "counted" BOOLEAN NOT NULL DEFAULT false;
    -- The old app did not distinguish unmeasured stock from a measured zero.
    UPDATE "InventoryLine" AS l SET "counted" = true
    FROM "InventorySession" AS s WHERE s.id = l."inventorySessionId"
      AND (l."endStock" <> 0 OR s.status = 'completed');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"InventoryLine"'::regclass
                 AND attname = 'revision' AND NOT attisdropped) THEN
    ALTER TABLE "InventoryLine" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = '"UserProfile"'::regclass
                 AND attname = 'deletionRequestedAt' AND NOT attisdropped) THEN
    ALTER TABLE "UserProfile" ADD COLUMN "deletionRequestedAt" TIMESTAMP(3);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = '"InventoryStockMode"'::regtype AND enumlabel = 'grams') THEN
    ALTER TYPE "InventoryStockMode" ADD VALUE 'grams';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = '"InventoryStockMode"'::regtype AND enumlabel = 'kilograms') THEN
    ALTER TYPE "InventoryStockMode" ADD VALUE 'kilograms';
  END IF;
END
$inventory$;
