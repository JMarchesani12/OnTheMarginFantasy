import { Link, useParams, useSearchParams } from "react-router-dom";
import TransactionHistory from "../../components/League/TransactionHistory";
import { useLeagueContext } from "../../hooks/useLeagueContext";
import "./LeagueDetailPage.css";

export default function LeagueTransactionHistoryPage() {
  const { league_id } = useParams();
  const [params] = useSearchParams();
  const context = useLeagueContext(league_id);
  const league = context.league;
  const teamView = params.get("scope") === "team";
  return <main className="transaction-history-page">
    <Link className="league-detail__back" to={league ? `/leagues/${league.leagueId}?view=overview` : "/leagues"}>← Back to {league ? "Team & League" : "Leagues"}</Link>
    <header className="transaction-history-page__header">
      <p>{league?.leagueName}</p>
      <h1>Transaction history</h1>
      <p>Trades and add/drop moves, newest first.</p>
      {league && <nav className="transaction-history-page__scope" aria-label="History scope">
        {context.isMember && <Link to={`?scope=team`} aria-current={teamView ? "page" : undefined}>Your team</Link>}
        <Link to={`?scope=league`} aria-current={!teamView ? "page" : undefined}>League</Link>
      </nav>}
    </header>
    {!league && <p role="status">{context.loading ? "Loading league…" : context.error ?? "League not found."}</p>}
    {context.canRetry && <button type="button" onClick={context.retry}>Retry</button>}
    {league && teamView && (!context.isMember || league.memberId == null) ? <p>League membership is required to view your team history.</p> :
      league && <TransactionHistory key={`${context.scopeKey}:${teamView ? league.memberId : "league"}`}
        leagueId={league.leagueId} memberId={teamView ? league.memberId ?? undefined : undefined} isCurrent={context.isCurrent} />}
  </main>;
}
