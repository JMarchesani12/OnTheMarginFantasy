"""Exercise playoff SQL/migration against an owned, disposable local PostgreSQL.

Requires the same cached image as maintenance_jobs.py. No remote DSN, dotenv,
provider requests, or production jobs. Run from the repository root.
"""
from pathlib import Path
import sys
import time
from uuid import uuid4

import psycopg2
from sqlalchemy import create_engine
from flask import Flask, jsonify

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from maintenance_jobs import IMAGE, docker, require_local_docker
from endpoints.schedule.read_service import ScheduleReadService
from endpoints.scoring.service import ScoringService, ScoringReadService
from endpoints.scoring.contracts import ScoringRejected


def main():
    require_local_docker()
    name = 'otm-playoff-test-' + uuid4().hex
    conn = engine = None
    started = False
    try:
        docker('run', '--detach', '--rm', '--pull=never', '--name', name,
               '--env', 'POSTGRES_HOST_AUTH_METHOD=trust', '--env', 'POSTGRES_DB=' + name,
               '--publish', '127.0.0.1::5432', IMAGE)
        started = True
        port = int(docker('port', name, '5432/tcp').split(':')[-1])
        deadline = time.monotonic() + 30
        while conn is None:
            try:
                conn = psycopg2.connect(host='127.0.0.1', port=port, user='postgres', dbname=name, connect_timeout=2)
            except psycopg2.OperationalError:
                if time.monotonic() >= deadline:
                    raise RuntimeError('Owned fixture startup timeout') from None
                time.sleep(.2)
        conn.autocommit = True
        def execute(sql):
            with conn.cursor() as cursor:
                cursor.execute(sql)
                return cursor.fetchall() if cursor.description else None
        assert execute('SELECT current_database()') == [(name,)]
        execute('''
            CREATE TABLE "League" (id int, sport int, "seasonYear" int, settings jsonb);
            CREATE TABLE "SportSeason" (id int, "sportId" int, "seasonYear" int);
            CREATE TABLE "Week" (id int, "leagueId" int, "weekNumber" int, "startDate" timestamptz, "endDate" timestamptz);
            CREATE TABLE "SportSeasonSubdivision" ("sportSeasonId" int, code text, "postseasonStart" date, "postseasonEnd" date);
            CREATE TABLE "SeasonPhase" (id int, "sportSeasonId" int, type text, rules jsonb, "startDate" timestamptz, "endDate" timestamptz);
            CREATE TABLE "LeagueMember" (id int, "leagueId" int, "teamName" text);
            CREATE TABLE "LeagueTeamSlot" ("leagueId" int, "memberId" int, "sportTeamId" int, "acquiredWeek" int, "droppedWeek" int);
            CREATE TABLE "School" (id int, name text);
            CREATE TABLE "SportTeam" (id int, "sportId" int, "schoolId" int, tier int);
            CREATE TABLE "GameResult" (id int, "externalGameId" text, date timestamptz, "timeTBD" boolean,
                "isCompleted" boolean, sport int, "sportSeasonId" int, "seasonPhaseId" int, broadcast text,
                "homeTeamId" int, "awayTeamId" int, "homeTeamName" text, "awayTeamName" text, "homeScore" int, "awayScore" int);
            CREATE TABLE "WeeklyTeamScore" ("leagueId" int, "weekId" int, "memberId" int,
                "pointDifferential" int, rank int, "pointsAwarded" bigint NOT NULL);
            INSERT INTO "League" VALUES (33,2,2020,'{}');
            INSERT INTO "SportSeason" VALUES (22,2,2020);
            INSERT INTO "Week" VALUES (100,33,20,'2020-12-21','2020-12-27 23:59:59.999999+00');
            INSERT INTO "SeasonPhase" VALUES (1,22,'PrimaryPlayoffs','{}','2020-12-16','2021-01-25');
            INSERT INTO "LeagueMember" SELECT i,33,'Owner '||i FROM generate_series(1,5) i;
            INSERT INTO "LeagueTeamSlot" VALUES (33,1,1,20,NULL),(33,3,2,20,NULL),(33,5,3,20,NULL),
                (33,2,3,21,NULL),(33,4,2,1,20);
            INSERT INTO "SportTeam" SELECT i,2,i,1 FROM generate_series(1,4) i;
            INSERT INTO "School" SELECT i,'Team '||i FROM generate_series(1,4) i;
            INSERT INTO "GameResult" SELECT i,'game-'||i,'2020-12-22',false,true,2,22,1,NULL,i,4,'Team '||i,'Team 4',
                CASE WHEN i=1 THEN 20 ELSE 5 END,10 FROM generate_series(1,3) i;
            INSERT INTO "WeeklyTeamScore" VALUES (33,100,1,0,1,2);
        ''')
        migration = Path(__file__).resolve().parents[2] / 'migrations/20261205_fractional_weekly_points.sql'
        execute(migration.read_text())
        assert execute('SELECT "pointsAwarded" FROM "WeeklyTeamScore"')[0][0] == 2
        engine = create_engine(f'postgresql+psycopg2://postgres@127.0.0.1:{port}/{name}')
        scoring = ScoringService(engine, ScheduleReadService(engine))
        def score():
            with engine.begin() as transaction:
                result = scoring.compute_weekly_scores_for_job(33,20,conn=transaction)
            return {row['memberId']:row['pointsAwarded'] for row in result['scores']}
        expected = {1:3,2:0,3:1.5,4:0,5:1.5}
        assert score() == expected
        assert score() == expected
        rows = ScoringReadService(engine).get_weekly_points_for_job(33,[20])
        with Flask(__name__).app_context():
            payload = jsonify(results=rows).get_json()
        assert {r['memberId']:r['pointsAwarded'] for r in payload['results']} == expected
        assert all(isinstance(r['pointsAwarded'], (int,float)) for r in payload['results'])
        execute('UPDATE "Week" SET "startDate"=NULL')
        assert score() == expected
        execute('UPDATE "GameResult" SET "isCompleted"=NULL WHERE id=2')
        try:
            score()
            raise AssertionError('Unknown completion must reject scoring')
        except ScoringRejected:
            pass
        assert dict(execute('SELECT "memberId","pointsAwarded" FROM "WeeklyTeamScore"')) == expected
        # Reproduce the reported case: imported FCS window, undated phases,
        # and already-ingested games that have no seasonPhaseId.
        execute('''UPDATE "GameResult" SET "isCompleted"=true,"seasonPhaseId"=NULL;
            UPDATE "SportTeam" SET tier=2;
            UPDATE "SeasonPhase" SET "startDate"=NULL,"endDate"=NULL;
            INSERT INTO "SportSeasonSubdivision" VALUES (22,'FCS','2020-11-28','2021-01-11'),(22,'FBS','2020-12-13','2021-01-25');''')
        assert score() == expected
        schedule = ScheduleReadService(engine)
        with engine.begin() as transaction:
            games = schedule.get_member_games_for_week(33,3,20,conn=transaction)
        assert games[0]['tournamentAdjustment']['positiveOnly'] is True
        assert games[0]['memberPointDiff'] == 0
        # Inclusive end date and exact start date; FBS keeps its own window.
        for date,tier,expected_postseason in [
            ('2020-11-27 23:59:59+00',2,False),('2020-11-28 00:00:00+00',2,True),
            ('2021-01-11 23:59:59+00',2,True),('2021-01-12 00:00:00+00',2,False),
            ('2020-11-28 12:00:00+00',1,False),('2020-12-13 12:00:00+00',1,True),
        ]:
            from rules.footballPostseason import FOOTBALL_POSTSEASON_SQL
            execute(f'''UPDATE "GameResult" SET date='{date}'; UPDATE "SportTeam" SET tier={tier}''')
            assert execute('SELECT '+FOOTBALL_POSTSEASON_SQL+' FROM "GameResult" gr')[0][0] is expected_postseason
        execute("""UPDATE "Week" SET "startDate"='2021-01-25 06:00:00+00',"endDate"='2021-01-25 23:59:59+00'""")
        execute('DELETE FROM "GameResult"')
        with engine.begin() as transaction:
            assert scoring.repository.week_metadata(transaction,33,20)._mapping['isPostseasonWeek'] is True
        assert score() == dict.fromkeys(range(1,6),0)
        execute('''INSERT INTO "SportSeason" VALUES (23,2,2026);
            INSERT INTO "SportSeasonSubdivision" VALUES (23,'FCS','2026-11-29','2027-01-04'),(23,'FBS','2026-12-14','2027-01-24');''')
        windows_migration = migration.with_name('20261205_football_postseason_windows.sql')
        execute(windows_migration.read_text())
        from datetime import date
        assert execute('''SELECT code,"postseasonStart","postseasonEnd" FROM "SportSeasonSubdivision"
            WHERE "sportSeasonId"=23 ORDER BY code''') == [
                ('FBS',date(2026,12,13),date(2027,1,25)),('FCS',date(2026,11,28),date(2027,1,11))]
        assert execute('SELECT COUNT(*) FROM "SportSeasonSubdivision" WHERE "sportSeasonId"=22') == [(2,)]
        print('PASS: migration preserves old awards; real PostgreSQL ownership/scoring, shared ties, numeric JSON, replay, NULL starts, unknown completion rollback, empty weeks, and subdivision postseason boundaries')
    finally:
        if engine is not None:
            engine.dispose()
        if conn is not None:
            conn.close()
        if started:
            docker('rm','--force',name)


if __name__ == '__main__':
    main()
