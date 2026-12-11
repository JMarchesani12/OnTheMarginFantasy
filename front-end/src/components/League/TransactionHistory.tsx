import SearchableSelect from "../SearchableSelect";
import { useCallback, useEffect, useState } from "react";
import { getTransactionHistory } from "../../api/transaction";
import { READ_ERROR, safeErrorMessage } from "../../api/safeError";
import { useRequestScope } from "../../hooks/useRequestScope";
import type { PendingTransaction } from "../../types/roster";
import "./TransactionHistory.css";

type Props = { leagueId: number; memberId?: number; isCurrent: () => boolean };
const isAddDrop = (type: string) => ["FREE_AGENT", "ADD_DROP", "ADD_DROP_REQUEST"].includes(type);
const statusLabel = (status: string) => status === "PENDING_APPLY" ? "Awaiting application" :
  status.toLowerCase().replace(/_/g, " ").replace(/^\w/, c => c.toUpperCase());
const teamNames = (teams: PendingTransaction["fromTeams"], ids?: number[] | null) =>
  teams?.length ? teams.map(team => team.conferenceName ? `${team.displayName} (${team.conferenceName})` : team.displayName).join(", ") : ids?.map(id => `Team #${id}`).join(", ") ?? "";

export default function TransactionHistory({ leagueId, memberId, isCurrent }: Props) {
  const scope = useRequestScope(isCurrent);
  const [transactions, setTransactions] = useState<PendingTransaction[]>([]);
  const [filter, setFilter] = useState("all");
  const [conference, setConference] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!scope.isCurrent()) return;
    const request = scope.capture("history");
    setLoading(true);
    setError(null);
    try {
      const data = await getTransactionHistory(leagueId, request.signal);
      if (request()) setTransactions(data);
    } catch (err: unknown) {
      if (request()) setError(safeErrorMessage(err, READ_ERROR));
    } finally {
      if (request()) setLoading(false);
    }
  }, [leagueId, scope]);
  useEffect(() => { void load(); return () => scope.cancel("history"); }, [load, scope]);
  const scopedTransactions = transactions.filter(tx => memberId == null || tx.memberFromId === memberId || tx.memberToId === memberId);
  const conferences = [...new Set(scopedTransactions.flatMap(tx => [...(tx.fromTeams ?? []), ...(tx.toTeams ?? [])]
    .flatMap(team => team.conferenceName ? [team.conferenceName] : [])))].sort((a, b) => a.localeCompare(b));
  const visible = scopedTransactions.filter(tx =>
    (!conference || [...(tx.fromTeams ?? []), ...(tx.toTeams ?? [])].some(team => team.conferenceName === conference)) &&
    (filter === "all" || (filter === "trade" ? tx.type === "TRADE" : isAddDrop(tx.type)))
  ).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id);
  const memberName = (id: number | null, name?: string | null) => name ?? (id == null ? "Unassigned" : `Member #${id}`);

  const renderTransaction = (tx: PendingTransaction) => {
    const addDrop = isAddDrop(tx.type);
    const from = memberName(tx.memberFromId, tx.memberFromDisplayName);
    const to = memberName(tx.memberToId, tx.memberToDisplayName);
    const outgoing = teamNames(tx.fromTeams, tx.fromTeamIds);
    const incoming = teamNames(tx.toTeams, tx.toTeamIds);
    return <li className="transaction-history__row" key={tx.id}>
      <div className="transaction-history__date">
        <span>{new Date(tx.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span>
        {tx.weekNumber != null && <span>Week {tx.weekNumber}</span>}
      </div>
      <div className="transaction-history__move">
        <div className="transaction-history__heading"><span className="transaction-history__type">{addDrop ? "Add/Drop" : "Trade"}</span><strong>{addDrop ? from : `${from} ↔ ${to}`}</strong></div>
        {addDrop ? <div className="transaction-history__changes">
          {incoming && <p><span className="transaction-history__add">+ Add</span> {incoming}</p>}
          {outgoing && <p><span className="transaction-history__drop">− Drop</span> {outgoing}</p>}
        </div> : <div className="transaction-history__changes">
          <p><span>{from} sends</span> {outgoing || "No teams"}</p>
          <p><span>{to} sends</span> {incoming || "No teams"}</p>
        </div>}
      </div>
      <span className={`transaction-history__status${tx.status === "COMPLETED" ? " transaction-history__status--completed" : ""}`}>{statusLabel(tx.status)}</span>
    </li>;
  };
  const weeks = new Map<number | null, PendingTransaction[]>();
  visible.forEach(tx => {
    const week = tx.weekNumber ?? null;
    const group = weeks.get(week) ?? [];
    group.push(tx);
    weeks.set(week, group);
  });
  const weekGroups = [...weeks.entries()].sort(([a], [b]) =>
    a == null ? 1 : b == null ? -1 : b - a);

  return <section className="transaction-history" aria-label="Transaction history">
    <div className="transaction-history__toolbar">
      <div className="transaction-history__filters" role="group" aria-label="Transaction type">
        {[["all", "All"], ["trade", "Trades"], ["addDrop", "Add/Drop"]].map(([value, label]) =>
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      <div className="transaction-history__conference">
        <label htmlFor="history-conference">Conference</label>
        <SearchableSelect id="history-conference" value={conference} onChange={setConference}
          options={[{ value: "", label: "All conferences" }, ...conferences.map(name => ({ value: name, label: name }))]} />
      </div>
      <button className="transaction-history__refresh" type="button" onClick={load} disabled={loading} aria-label="Refresh transaction history">Refresh</button>
    </div>
    <div aria-live="polite">
      {loading && <p className="transaction-history__message">Loading transaction history…</p>}
      {error && <p className="transaction-history__message" role="alert">{error} Use Refresh to try again.</p>}
      {!loading && !error && visible.length === 0 && <p className="transaction-history__message">No transactions match this view.</p>}
    </div>
    {!loading && !error && visible.length > 0 &&
      <div className="transaction-history__weeks">
        {weekGroups.map(([week, moves]) => <section className="transaction-history__week" key={week ?? "unassigned"}>
          <header className="transaction-history__week-header">
            <h2>{week == null ? "Unassigned week" : `Week ${week}`}</h2>
            <span>{moves.length} {moves.length === 1 ? "move" : "moves"}</span>
          </header>
          <ol className="transaction-history__list">{moves.map(renderTransaction)}</ol>
        </section>)}
      </div>}
  </section>;
}
