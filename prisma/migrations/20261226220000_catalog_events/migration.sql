DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(26220000);
  CREATE TABLE IF NOT EXISTS "CatalogEvent" (
    "id" TEXT PRIMARY KEY,
    "productId" TEXT NOT NULL,
    "barId" TEXT,
    "actorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS "CatalogEvent_productId_createdAt_idx" ON "CatalogEvent"("productId","createdAt");
  CREATE INDEX IF NOT EXISTS "CatalogEvent_kind_createdAt_idx" ON "CatalogEvent"("kind","createdAt");
END $$;
