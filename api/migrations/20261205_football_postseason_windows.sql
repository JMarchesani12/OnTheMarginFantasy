-- Sync only the 2026 football postseason windows from the reviewed manifest.
-- No league calendars, game rows, ownership, or stored scores are rewritten.
-- Review the current values before applying to the intended database:
SELECT ss."seasonYear", sd.code, sd."postseasonStart", sd."postseasonEnd"
FROM public."SportSeasonSubdivision" sd
JOIN public."SportSeason" ss ON ss.id=sd."sportSeasonId"
WHERE ss."sportId"=2 AND ss."seasonYear"=2026
ORDER BY sd.code;

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $migration$
BEGIN
    IF (SELECT COUNT(*) FROM public."SportSeasonSubdivision" sd
        JOIN public."SportSeason" ss ON ss.id=sd."sportSeasonId"
        WHERE ss."sportId"=2 AND ss."seasonYear"=2026 AND sd.code IN ('FBS','FCS')) <> 2 THEN
        RAISE EXCEPTION 'Expected existing FBS and FCS windows for football 2026; run season metadata setup first';
    END IF;
END;
$migration$;

UPDATE public."SportSeasonSubdivision" sd
SET "postseasonStart"=expected.start_date,
    "postseasonEnd"=expected.end_date
FROM public."SportSeason" ss,
    (VALUES ('FCS', DATE '2026-11-28', DATE '2027-01-11'),
            ('FBS', DATE '2026-12-13', DATE '2027-01-25')) AS expected(code,start_date,end_date)
WHERE sd."sportSeasonId"=ss.id
  AND ss."sportId"=2 AND ss."seasonYear"=2026
  AND sd.code=expected.code
RETURNING sd.code,sd."postseasonStart",sd."postseasonEnd";
COMMIT;
