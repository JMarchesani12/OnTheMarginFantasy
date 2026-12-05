"""Postseason weekly points use played-game ownership and shared places."""
import datetime as dt
import unittest
from endpoints.scoring.service import ScoringService
from test_league_read_authorization import ReadDatabase


class PlayoffService(ScoringService):
    def __init__(self, db, games, postseason=True):
        super().__init__(db, None)
        self.games = games
        self.postseason = postseason

    def _get_week_by_number(self, league_id, week_number, conn=None):
        return {'id': 100, 'weekNumber': week_number, 'isPostseasonWeek': self.postseason}

    def _get_league_members(self, league_id, conn=None):
        return [{'id': i, 'teamName': f'Owner {i}'} for i in range(1, 6)]

    def _get_weekly_member_games(self, league_id, member_id, week_number, conn=None, **kwargs):
        return self.games.get(member_id, [])

    def apply_weekly_tiebreakers(self, league_id, week_number, members, **kwargs):
        if self.postseason:
            raise AssertionError('Postseason ties must share points')
        return members


def played(margin=0, **kwargs):
    return {'memberPointDiff': margin, 'isCompleted': True, 'ownsHome': True,
            'ownsAway': False, **kwargs}


class PlayoffWeeklyScoringTests(unittest.TestCase):
    def setUp(self):
        self.db = ReadDatabase()
        self.addCleanup(self.db.connection.close)
        self.db.connection.executescript('''
            CREATE TABLE "Week" (id INTEGER, "leagueId" INTEGER);
            INSERT INTO "Week" VALUES (100, 33);
            CREATE TABLE WeeklyTeamScore (leagueId INTEGER, weekId INTEGER,
                memberId INTEGER, pointDifferential INTEGER, rank INTEGER, pointsAwarded NUMERIC);
        ''')

    def score(self, games, postseason=True, conn=None):
        return PlayoffService(self.db, games, postseason).compute_weekly_scores_for_job(33, 20, conn=conn)

    def awards(self, result):
        return {row['memberId']: row['pointsAwarded'] for row in result['scores']}

    def test_no_games_awards_everyone_zero(self):
        self.assertEqual(self.awards(self.score({})), dict.fromkeys(range(1, 6), 0))

    def test_only_participating_owners_earn_points(self):
        self.assertEqual(self.awards(self.score({1:[played(10)], 3:[played(7)], 5:[played(2)]})),
                         {1:3, 2:0, 3:2, 4:0, 5:1})

    def test_one_losing_owner_still_participates(self):
        self.assertEqual(self.awards(self.score({4:[played()]})), {1:0, 2:0, 3:0, 4:1, 5:0})

    def test_tied_losses_split_places_and_persist_fractional_points_on_retries(self):
        games = {1:[played(10)], 3:[played()], 5:[played()]}
        for _ in range(2):
            result = self.score(games)
            self.assertEqual(self.awards(result), {1:3, 2:0, 3:1.5, 4:0, 5:1.5})
            ranks = {row['memberId']: row['rank'] for row in result['scores']}
            self.assertEqual(ranks[3], ranks[5])
            rows = self.db.connection.execute('SELECT memberId, pointsAwarded FROM WeeklyTeamScore').fetchall()
            self.assertEqual(dict(rows), {1:3, 2:0, 3:1.5, 4:0, 5:1.5})

    def test_all_participants_tied_share_all_available_places(self):
        self.assertEqual(self.awards(self.score({1:[played()], 2:[played()], 3:[played()]})),
                         {1:2, 2:2, 3:2, 4:0, 5:0})

    def test_equal_winning_totals_share_first_and_second_places(self):
        self.assertEqual(self.awards(self.score({1:[played(8)], 2:[played(3),played(5)], 3:[played()]})),
                         {1:2.5, 2:2.5, 3:1, 4:0, 5:0})

    def test_double_owned_game_establishes_participation_with_zero_margin(self):
        self.assertEqual(self.awards(self.score({2:[played(0, ownsAway=True)]})),
                         {1:0, 2:1, 3:0, 4:0, 5:0})

    def test_unplayed_games_do_not_establish_participation_or_add_margins(self):
        self.assertEqual(self.awards(self.score({1:[played(10)], 2:[played(5,isCompleted=False)]})),
                         {1:1, 2:0, 3:0, 4:0, 5:0})

    def test_unconfirmed_game_rejects_scoring_and_preserves_existing_awards(self):
        from endpoints.scoring.contracts import ScoringRejected
        self.score({1:[played(10)]})
        before = list(self.db.connection.execute('SELECT * FROM WeeklyTeamScore'))
        with self.assertRaisesRegex(ScoringRejected, 'completion'):
            self.score({1:[played(10, isCompleted=None)]})
        self.assertEqual(list(self.db.connection.execute('SELECT * FROM WeeklyTeamScore')), before)

    def test_regular_season_preserves_full_league_waterfall(self):
        self.assertEqual(self.awards(self.score({1:[played(10)]}, postseason=False)),
                         {1:5, 2:4, 3:3, 4:2, 5:1})

    def test_final_basketball_period_also_uses_participation(self):
        service = PlayoffService(self.db, {1:[played(8)]})
        service._get_week_by_number = lambda *_: {'id':100, 'isFinalPeriod':True,
            'endDate':dt.datetime(2020, 4, 6, tzinfo=dt.timezone.utc)}
        self.assertEqual(self.awards(service.compute_weekly_scores_for_job(33,20)),
                         {1:1, 2:0, 3:0, 4:0, 5:0})


class CalendarSqlDatabase(ReadDatabase):
    def execute(self, statement, params):
        from sqlalchemy import text
        sql = str(statement).replace("CAST(gr.date AT TIME ZONE 'UTC' AS date)", "date(gr.date)")
        sql = sql.replace("CAST(w.\"startDate\" AT TIME ZONE 'UTC' AS date)", 'date(w."startDate")')
        sql = sql.replace("CAST(w.\"endDate\" AT TIME ZONE 'UTC' AS date)", 'date(w."endDate")')
        return super().execute(text(sql), params)


class PostseasonCalendarTests(unittest.TestCase):
    def setUp(self):
        from endpoints.scoring.repository import ScoringRepository
        self.repository = ScoringRepository()
        self.db = CalendarSqlDatabase()
        self.addCleanup(self.db.connection.close)
        self.db.connection.executescript('''
            CREATE TABLE League (id INTEGER, sport INTEGER, seasonYear INTEGER);
            CREATE TABLE SportSeason (id INTEGER, sportId INTEGER, seasonYear INTEGER);
            CREATE TABLE Week (id INTEGER, leagueId INTEGER, weekNumber INTEGER, startDate TEXT, endDate TEXT);
            CREATE TABLE SeasonPhase (id INTEGER, sportSeasonId INTEGER, type TEXT, rules TEXT, startDate TEXT, endDate TEXT);
            CREATE TABLE GameResult (sport INTEGER, sportSeasonId INTEGER, seasonPhaseId INTEGER, date TEXT, homeTeamId INTEGER, awayTeamId INTEGER);
            CREATE TABLE SportTeam (id INTEGER, sportId INTEGER, tier INTEGER);
            CREATE TABLE SportSeasonSubdivision (sportSeasonId INTEGER, code TEXT, postseasonStart TEXT, postseasonEnd TEXT);
            INSERT INTO League VALUES (33,2,2026);
            INSERT INTO SportSeason VALUES (22,2,2026);
            INSERT INTO Week VALUES (100,33,20,'2026-12-21','2026-12-27');
            INSERT INTO SeasonPhase VALUES (1,22,'RegularSeason','{}','2026-08-01','2026-12-15');
            INSERT INTO SeasonPhase VALUES (2,22,'PrimaryPlayoffs','{}','2026-12-16','2027-01-25');
        ''')

    def postseason(self):
        return bool(self.repository.week_metadata(self.db,33,20)._mapping['isPostseasonWeek'])

    def test_empty_playoff_week_is_recognized_from_calendar(self):
        self.assertTrue(self.postseason())

    def test_legacy_null_start_uses_the_same_bounds_as_member_game_reads(self):
        self.db.connection.execute('UPDATE Week SET startDate=NULL')
        self.assertTrue(self.postseason())

    def test_regular_game_in_mixed_week_preserves_regular_ranking(self):
        self.db.connection.execute("INSERT INTO GameResult (sport,sportSeasonId,seasonPhaseId,date) VALUES (2,22,1,'2026-12-22')")
        self.assertFalse(self.postseason())

    def test_playoff_game_does_not_require_new_phase_rule_configuration(self):
        self.db.connection.execute("INSERT INTO GameResult (sport,sportSeasonId,seasonPhaseId,date) VALUES (2,22,2,'2026-12-22')")
        self.assertTrue(self.postseason())

    def test_positive_only_tournament_week_is_postseason(self):
        self.db.connection.execute('''UPDATE SeasonPhase SET type='NationalTournament', rules='{"positiveOnly":true}' WHERE id=2''')
        self.assertTrue(self.postseason())

    def test_regular_week_does_not_change(self):
        self.db.connection.execute("UPDATE Week SET startDate='2026-10-01',endDate='2026-10-07'")
        self.assertFalse(self.postseason())

    def test_other_season_and_other_sport_games_do_not_change_week_classification(self):
        self.db.connection.execute("INSERT INTO GameResult (sport,sportSeasonId,seasonPhaseId,date) VALUES (2,99,1,'2026-12-22'),(1,22,1,'2026-12-22')")
        self.assertTrue(self.postseason())


    def test_football_subdivision_window_is_used_without_dated_playoff_phases(self):
        self.db.connection.executescript('''DELETE FROM SeasonPhase WHERE id=2;
            INSERT INTO SportSeasonSubdivision VALUES (22,'FCS','2026-11-28','2027-01-11');
            INSERT INTO SportTeam VALUES (1,2,2),(2,2,2);
            INSERT INTO GameResult VALUES (2,22,NULL,'2026-12-22',1,2);''')
        self.assertTrue(self.postseason())

    def test_empty_subdivision_postseason_week_is_recognized(self):
        self.db.connection.executescript('''DELETE FROM SeasonPhase WHERE id=2;
            INSERT INTO SportSeasonSubdivision VALUES (22,'FCS','2026-11-28','2027-01-11');''')
        self.assertTrue(self.postseason())

    def test_fbs_regular_game_does_not_use_the_fcs_window(self):
        self.db.connection.executescript('''DELETE FROM SeasonPhase WHERE id=2;
            UPDATE Week SET startDate='2026-11-28',endDate='2026-12-04';
            INSERT INTO SportSeasonSubdivision VALUES (22,'FCS','2026-11-28','2027-01-11'),(22,'FBS','2026-12-13','2027-01-25');
            INSERT INTO SportTeam VALUES (1,2,1),(2,2,1);
            INSERT INTO GameResult VALUES (2,22,NULL,'2026-11-28',1,2);''')
        self.assertFalse(self.postseason())

    def test_week_starting_during_final_postseason_day_is_still_postseason(self):
        self.db.connection.executescript('''DELETE FROM SeasonPhase WHERE id=2;
            UPDATE Week SET startDate='2027-01-11T06:00:00',endDate='2027-01-11T23:59:59';
            INSERT INTO SportSeasonSubdivision VALUES (22,'FCS','2026-11-28','2027-01-11');''')
        self.assertTrue(self.postseason())
