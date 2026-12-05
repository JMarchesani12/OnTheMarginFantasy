"""Football postseason fallback for games without dated SeasonPhase metadata.

Football tiers are subdivision identities (1=FBS, 2=FCS). Both teams must be
in that subdivision. Window dates are imported from the season manifest and
are inclusive, matching its default UTC calendar.
"""

FOOTBALL_POSTSEASON_SQL = '''(gr.sport=2 AND EXISTS (
    SELECT 1 FROM "SportSeasonSubdivision" football_window
    JOIN "SportTeam" football_home ON football_home.id=gr."homeTeamId" AND football_home."sportId"=gr.sport
    JOIN "SportTeam" football_away ON football_away.id=gr."awayTeamId" AND football_away."sportId"=gr.sport
    WHERE football_window."sportSeasonId"=gr."sportSeasonId"
      AND football_window.code=CASE football_home.tier WHEN 1 THEN 'FBS' WHEN 2 THEN 'FCS' END
      AND football_home.tier=football_away.tier
      AND CAST(gr.date AT TIME ZONE 'UTC' AS date)
          BETWEEN football_window."postseasonStart" AND football_window."postseasonEnd"
))'''
