# API and league behavior

## Identity and requests

HTTP adapters resolve verified principals into explicit actors; caller-supplied user/member IDs do not establish authority. Services own authorization and transaction policy; repositories use supplied connections and named SQL. Trusted job operations are explicit for_job ports, never a request-controlled mode. Disabled manual-pick, week-generation and trade-application HTTP writes remain disabled.

Application profiles are read/provisioned through the authenticated API. CurrentUserProvider owns that work; AuthProvider manages sessions. A linked Supabase UUID identifies at most one application User; legacy null UUIDs remain allowed. Foreign-profile reads/updates are denied, and profile setup verifies returned identity. Account/credential changes invalidate old actionable state and stale responses.

Responses use safe error messages and request IDs. Browser API helpers suppress arbitrary server/network text and preserve cancellation/outcome semantics. Request validation bounds supported integer/list inputs and rejects malformed shapes before domain mutation. Do not use raw exception/SQL/provider text as user-facing messages.

## League membership and initialization

numPlayers is the current member count, not a maximum capacity. Admission approves membership atomically under the league/admission locks. There is no hard league-size limit. Pre-draft rounds use actual membership and season-specific conference capacity: `min(sport.maxDraftRounds, floor(sum(min(conference team count, owner count * conference cap)) / owner count))`. Creation and pre-draft membership changes recalculate capacity; live/completed drafts are never resized. Starting requires at least one full round.

League creation and initial weeks/rules/draft state use one transaction. Existing initialized week plans return canonical rows rather than rewriting history. Week numbers are unique within a league; member scores are unique per league/week/member and reference members/weeks in that same league.

## Ownership, conferences and caps

LeagueTeamSlot uses half-open week intervals: acquiredWeek is included, droppedWeek is excluded. Adjacent and permitted empty intervals are valid; overlapping ownership for a league/team is excluded. Ownership points to a member of the same league. Mutating workflows use the shared ownership mutex and their domain row locks; supplied-connection paths must not acquire/commit a detached transaction.

Conference membership resolves the league's season first, falling back to the default only when that team has no seasonal row. Invalid seasonal mappings must not silently fall back. Draft/transaction teams need a valid same-sport conference mapping; there is no uncapped Independent bucket. Conference cap 0 allows no teams, positive values impose that limit, and missing/negative values are configuration errors.

Shared ownership reads use the caller's connection and explicit league/week context. Services retain authorization, cap policy, locking and write timing; draft DISTINCT-team and free-agent active-row counts have distinct semantics.

## Drafts and transactions

Draft controls, ordering, picks and snapshot reads have separate services/repositories. Draft order validates membership/permutation; start/control transitions serialize on league/draft state. Allocation, ownership and state transitions share a transaction. Conferences are optional within their per-owner caps; legal picks are not reserved to protect future roster completion. Owners with no legal picks lose remaining turns and may finish with smaller rosters. Exhaustion skips do not create fake picks or ownership records. The timeout worker also detects stuck live turns without waiting for an expired clock, validates caps before advancing, and polls at a 30-second bound. Socket connect/join/delivery recheck session/current membership; removed members or expired credentials must not receive private snapshots. See [draft boundaries](../api/endpoints/draft/README.md).

A trade proposed while the current week is locked targets the next eligible unlocked week. Proposal/acceptance do not rewrite the locked current-week roster; pending accepted changes are applied by the weekly workflow at their eligible boundary. Deadlines, caps, ownership and future-period availability can still reject a trade. See [transaction boundaries](../api/endpoints/transaction/README.md).

## Weekly completion and finalization

Weekly completion closes eligible weeks and retries eligible pending work even when no new week needs scoring. Pending changes apply once their assigned week's preceding week has successfully closed. Failed work remains retryable rather than being silently marked complete. Stored weekly score replacement locks its scoped Week and writes the replacement atomically.

Each sport-season finalizes atomically only after all league weeks are closed, pending changes resolved, memberships present and standings valid. Numeric totals must be finite and member coverage exact. A failed/blocked season remains retryable while other seasons proceed. Finalization marks league/season completion; it does not rewrite score/ownership history. Its command considers all eligible ended seasons, not a caller-supplied single season. See [operations](operations.md).

## Calendars and game references

Season metadata changes do not automatically rewrite existing league calendars. Calendar repair previews changes by default and only applies to eligible unused Pre-Draft leagues. Draft, ownership, transaction, stored-score, locked-period or finalized-season history blocks mutation. Kept week IDs are retained; referenced periods are not silently removed. Historical remapping requires separate policy.

Season/game/conference references must agree on sport and phase/season scope. Unknown external game participants and optional phase may remain null; existing parent delete behavior is preserved. Scoring retains pinned league rules, season-specific conferences and tournament phase classification. [Season setup](../api/startSeasonJobs/README.md) documents bootstrap, period generation and postseason configuration.

## Season bonuses

Configured bonuses adjust manager season points, never team margins or stored weekly points. The season standings endpoint is the source for weeklyPoints, bonusPoints and totalPoints; the frontend Season column uses that response.

Conference awards sum each current roster team's final regular-season conference placement. Published conference win percentages determine shared competition places (two tied first both receive the first-place amount; the next team is third). Bottom places use the same rule from the bottom. Conference records, not overall records or playoff seeds, determine placement. Football conference championship games do not contribute. A team qualifying for both configured top and bottom bands in a small conference receives both configured amounts.

The farthest award applies once per manager separately in March Madness, FCS playoffs and the FBS College Football Playoff; the default configured amount is 3. Every tied manager receives the full amount. Secondary tournaments, ordinary bowls and conference championships are excluded. A winning final advances the champion beyond the runner-up. Verified completed games, complete known bracket coverage and valid advancement are required; unknown formats remain pending. A configured FBS/FCS league only evaluates that subdivision's national playoff.

Bonuses use current scoring-week ownership with acquiredWeek included and droppedWeek excluded. Before the first period, use its roster; after the season, use the final period's roster. Original drafters, previous owners and future pending acquirers do not retain/receive the team's award. Legacy playoffDepth.first remains readable; farthestInPlayoffs.farthest takes precedence when both exist, without double awards. Other legacy playoff places do not create extra awards.

Conference data is collected automatically from the public ESPN regular-season standings feed and stored as versioned validated snapshots. Provider year, subdivision, conference records and complete season-specific membership coverage must match. Nested divisions use their conference records across the parent conference, never division seeding. Invalid/missing records remain pending rather than receiving guessed placements. Known FBS/FCS independent groups have no conference placement and receive no conference award. A final snapshot requires collection after the configured regular-season end. Collection never replaces previous valid data with an empty/error response.

All bonuses and penalties are applied only by cronComputeFinalScoreboard through its finalization service. Before that transaction succeeds, ordinary standings reads return bonusPoints=0 and weekly-only totalPoints, even if conference standings or national playoff results are already complete. bonusStatus remains pending internally; the UI shows no bonus amounts or pending messages before season completion. Awarded bonus amounts are shown only for completed seasons. The finalizer computes awards after its season/week readiness checks, refuses incomplete bonus data, and freezes the accepted full standings plus snapshot references atomically. Subsequent reads display those frozen awards without recalculating them. Subsequent settings edits, imports or weekly data changes do not rewrite completed totals. Existing completed leagues without a frozen result need deliberate review before historical recomputation.

## Playoff weekly ranking points

Postseason-only weeks award N-to-1 points among owners whose teams played completed games in that period. Owners with no completed games receive 0; an empty playoff week awards everyone 0. Losing teams and double-owned games establish participation even when their game contribution is 0. Equal postseason scoring totals share the average awards for their occupied places, without regular-season tiebreakers: three participants with one winner and two tied losses receive 3, 1.5, 1.5. All owners still have a stored weekly score. Unknown game completion status blocks postseason scoring and preserves prior awards until completion is confirmed. Mixed weeks containing regular-season games preserve regular-season ranking. The combined basketball final period awards these points once it ends.

Deploy the separately applied `api/migrations/20261205_fractional_weekly_points.sql` before deploying this scoring change; weekly awards require numeric storage. Existing integer awards are preserved. This migration does not recalculate historical weeks or frozen season standings.

Football games without dated playoff phase metadata also use the imported `SportSeasonSubdivision.postseasonStart`/`postseasonEnd` window. Both teams must be in the same football subdivision (stored tier 1 = FBS, tier 2 = FCS); dates are inclusive in UTC. This drives both wins-only game scoring/blue schedule labels and postseason-only week classification. FCS's November 28 start does not mark FBS games as postseason. JSON manifests supply these stored windows during season setup; editing a JSON file alone does not update a running database.
