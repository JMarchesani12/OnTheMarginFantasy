import { safeResponse, safeJson, TRANSACTION_UNCERTAIN, READ_ERROR } from "./safeError";

import type { FreeAgencyResponse, OpenTradesResponse, PendingTransactionsResponse, TradeResponse, TradeResponseAction, VetoResponse } from "../types/roster";
import { apiFetch, API_BASE_URL } from "./client";

type FreeAgencyPayload = {
  weekId: number;
  weekNumber: number;
  memberId: number;
  addTeamId: number | null;
  dropTeamId: number | null;
};

type TradePayload = {
    weekId: number;
    weekNumber: number;
    fromMemberId: number;
    toMemberId: number;
    fromTeamIds: number[];
    toTeamIds: number[];
}

export async function submitFreeAgencyRequest(
  leagueId: number,
  weekNumber: number,
  weekId: number,
  memberId: number,
  addTeamId: number | null,
  dropTeamId: number | null
): Promise<FreeAgencyResponse> {
  const payload: FreeAgencyPayload = {
    weekId,
    weekNumber,
    memberId,
    addTeamId,
    dropTeamId,
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/freeAgency/addDrop`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), TRANSACTION_UNCERTAIN);

  const data = (await safeJson(res, TRANSACTION_UNCERTAIN)) as FreeAgencyResponse;
  return data;
}

export async function tradeRequestProposal(
  leagueId: number,
  weekNumber: number,
  weekId: number,
  toMemberId: number,
  fromMemberId: number,
  toTeamIds: number[],
  fromTeamIds: number[]
): Promise<TradeResponse> {
  const payload: TradePayload = {
    weekId,
    weekNumber,
    toMemberId,
    fromMemberId,
    toTeamIds,
    fromTeamIds
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/week/${weekId}/trade/propose`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), TRANSACTION_UNCERTAIN);

  const data = (await safeJson(res, TRANSACTION_UNCERTAIN)) as TradeResponse;
  return data;
}

export async function cancelTradeRequest(
    leagueId: number,
    transactionId: number,
    requesterMemberId: number,
): Promise<TradeResponse> {
  const payload = {
    "requesterMemberId": requesterMemberId
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transaction/${transactionId}/trade/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), TRANSACTION_UNCERTAIN);

  const data = (await safeJson(res, TRANSACTION_UNCERTAIN)) as TradeResponse;
  return data;
}

export async function responseToTradeRequest(
    leagueId: number,
    transactionId: number,
    response: TradeResponseAction,
    responderMemberId: number
): Promise<TradeResponse> {
  const payload = {
    "action": response,
    "responderMemberId": responderMemberId
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transaction/${transactionId}/trade/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), TRANSACTION_UNCERTAIN);

  const data = (await safeJson(res, TRANSACTION_UNCERTAIN)) as TradeResponse;
  return data;
}

export async function getOpenTradeRequests(
    leagueId: number,
    memberId: number,
  signal?: AbortSignal
): Promise<OpenTradesResponse> {
  const payload = {
    "memberId": memberId,
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transactions/trades/open`, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), READ_ERROR);

  const data = (await safeJson(res, READ_ERROR)) as OpenTradesResponse;
  return data;
}

export async function vetoTrade(
    leagueId: number,
    transactionId: number,
    memberId: number
): Promise<VetoResponse> {
  const payload = {
    "memberId": memberId,
  };

  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transaction/${transactionId}/trade/veto`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }), TRANSACTION_UNCERTAIN);

  const data = (await safeJson(res, TRANSACTION_UNCERTAIN)) as VetoResponse;
  return data;
}

export async function getPendingTradesAndAddDrop(
    leagueId: number,
  signal?: AbortSignal
): Promise<PendingTransactionsResponse> {
  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transaction/pending`, { signal }), READ_ERROR);

  const data = (await safeJson(res, READ_ERROR)) as PendingTransactionsResponse;
  return data;
}

export async function getTransactionHistory(leagueId: number, signal?: AbortSignal): Promise<PendingTransactionsResponse> {
  const res = await safeResponse(apiFetch(`${API_BASE_URL}/api/league/${leagueId}/transactions/history`, { signal }), READ_ERROR);
  return await safeJson(res, READ_ERROR) as PendingTransactionsResponse;
}
