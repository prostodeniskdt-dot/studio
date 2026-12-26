-- A single replaceable reading per sharing browser session, never inventory history.
DO $station$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM pg_advisory_xact_lock(20261226, 203000);
  IF to_regclass('"ScaleStation"') IS NULL THEN
    CREATE TABLE "ScaleStation" (
      "id" TEXT PRIMARY KEY,
      "sessionId" TEXT NOT NULL UNIQUE REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      "barId" TEXT NOT NULL REFERENCES "Bar"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      "code" TEXT NOT NULL,
      "cycle" INTEGER NOT NULL DEFAULT 0,
      "claimed" INTEGER NOT NULL DEFAULT -1,
      "sequence" INTEGER NOT NULL DEFAULT 0,
      "grams" INTEGER,
      "validUntil" TIMESTAMP(3) NOT NULL,
      "expiresAt" TIMESTAMP(3) NOT NULL,
      UNIQUE ("barId", "code")
    );
    CREATE INDEX "ScaleStation_expiresAt_idx" ON "ScaleStation"("expiresAt");
  END IF;
END
$station$;
