-- Required before deploying participation-only playoff weekly scoring.
-- Preserves existing integer awards and permits exact half-point shared places.
-- Apply separately to the approved database target; application startup does not run migrations.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE public."WeeklyTeamScore"
    ALTER COLUMN "pointsAwarded" TYPE numeric
    USING "pointsAwarded"::numeric;
COMMIT;
-- Recovery: keep numeric storage when rolling back application code. Casting to
-- bigint would round existing fractional awards and must not be used as recovery.
