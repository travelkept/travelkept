/**
 * What this device remembers of sync: which account each trip belongs to, what it last agreed with
 * that account's Drive, and the removals Drive has not got yet. A setting of the device like the
 * account, so it never travels with an archive.
 */
import { inRecentlyDeleted, waitingTrips, type ChangeTime, type TripId } from "../domain";
import { readDeletedFile } from "./trip-file";
import type { TripStore, TripTexts } from "./trip-store";

const KEY = "travelkept.sync";

/** What the device and Drive both held when they last agreed: the device's files and Drive's checksums. */
export interface Agreed {
  local: string;
  record?: string;
  deleted?: string;
}

export interface TripSync {
  /** Absent until the trip is uploaded or claimed, when it takes the account then signed in. */
  account?: string;
  /** Drive of that account has, or had, something of the trip. */
  uploaded?: true;
  /** It was in Recently deleted when last looked at. */
  binned?: true;
  agreed?: Agreed;
}

export interface SyncState {
  /** The account the device last synced with, kept after signing out. */
  account?: string;
  /** `exchanged`: a trip has gone to or come from that account's Drive. */
  accounts: Record<string, { exchanged?: true; syncedAt?: number }>;
  trips: Record<string, TripSync>;
  /** Trips removed for good here that their account's Drive does not know of yet. */
  removals: { id: TripId; at: ChangeTime; account: string }[];
  /** The question whether to upload the device's trips to another account, until answered. */
  question?: { email: string; trips: number };
}

export function newSyncState(): SyncState {
  return { accounts: {}, trips: {}, removals: [] };
}

/** A device whose storage cannot be read, or has nothing, reads as one that never synced. */
export function readSyncState(store?: Pick<Storage, "getItem">): SyncState {
  try {
    const text = (store ?? localStorage).getItem(KEY);
    // Written only by `saveSyncState`, so the shape is not checked field by field.
    return text === null ? newSyncState() : { ...newSyncState(), ...(JSON.parse(text) as SyncState) };
  } catch {
    return newSyncState();
  }
}

/** Throws when the device cannot keep it. */
export function saveSyncState(state: SyncState, store?: Pick<Storage, "setItem">): void {
  (store ?? localStorage).setItem(KEY, JSON.stringify(state));
}

export const lastAccount = (state: SyncState): string | undefined => state.account;
export const hasSyncedTo = (state: SyncState, email: string): boolean => state.accounts[email]?.exchanged === true;
/** Whether the device has ever synced to any account, which the delete confirms speak by. */
export const hasSynced = (state: SyncState): boolean => Object.values(state.accounts).some((a) => a.exchanged === true);
export const syncedAt = (state: SyncState, email: string): number | undefined => state.accounts[email]?.syncedAt;
export const pendingQuestion = (state: SyncState): { email: string; trips: number } | undefined => state.question;

/** Whether an account's Drive has, or had, something of the trip. */
export const isUploaded = (state: SyncState, id: TripId): boolean => state.trips[id]?.uploaded === true;

/** Records a trip removed for good. One Drive never had leaves nothing to carry there. */
export function addRemoval(state: SyncState, id: TripId, at: ChangeTime): SyncState {
  const { [id]: entry, ...trips } = state.trips;
  if (!entry?.uploaded || entry.account === undefined) return { ...state, trips };
  return { ...state, trips, removals: [...state.removals.filter((r) => r.id !== id), { id, at, account: entry.account }] };
}

/** Marks which of the device's trips are in Recently deleted now, `binned` being all of them. */
export function noteBinned(state: SyncState, binned: readonly TripId[]): SyncState {
  const trips: SyncState["trips"] = {};
  for (const [id, entry] of Object.entries(state.trips)) {
    const next = { ...entry };
    delete next.binned;
    trips[id] = next;
  }
  for (const id of binned) trips[id] = { ...trips[id], binned: true };
  return { ...state, trips };
}

/** Trips of an account other than `email`, which stay on this device while it is signed in. */
export function keptOnDevice(state: SyncState, email: string, deviceTrips: readonly TripId[]): number {
  return deviceTrips.filter((id) => (state.trips[id]?.account ?? email) !== email).length;
}

/**
 * On signing in: asks whether to upload the device's trips when it last synced with another account
 * (spec/features/sync.md, "Signing in"). A trip in Recently deleted is never uploaded to an account
 * it is not already in, so it is not asked about.
 */
export function signingIn(state: SyncState, email: string, deviceTrips: readonly TripId[]): SyncState {
  const next = { ...state };
  delete next.question;
  if (state.account === undefined || state.account === email) return next;
  const trips = deviceTrips.filter((id) => state.trips[id]?.account !== email && !state.trips[id]?.binned).length;
  return trips > 0 ? { ...next, question: { email, trips } } : next;
}

export function answerQuestion(state: SyncState, answer: "upload" | "keep", deviceTrips: readonly TripId[]): SyncState {
  const { question, ...next } = state;
  if (!question) return state;
  const trips = { ...state.trips };
  for (const id of deviceTrips) {
    const entry = trips[id];
    if (entry?.account === question.email || entry?.binned) continue;
    const old = entry?.account ?? state.account;
    // What was agreed with the old account says nothing of the new one's Drive.
    if (answer === "upload") trips[id] = { account: question.email };
    else if (old !== undefined) trips[id] = { ...entry, account: old };
  }
  return { ...next, account: question.email, trips };
}

/** Whether the trip's files put it in Recently deleted. One that cannot be read does, as the list has it. */
export function isBinned({ deleted }: TripTexts): boolean {
  if (deleted === undefined) return false;
  const read = readDeletedFile(deleted);
  return !read.ok || inRecentlyDeleted(read.deleted);
}

export async function fingerprint({ record, deleted }: TripTexts): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([record ?? null, deleted ?? null])));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The trips waiting to sync to `email` (the rule is the domain's `waitingTrips`). */
export async function countWaiting(store: TripStore, state: SyncState, email: string): Promise<number> {
  const trips: { account?: string; changed: boolean }[] = [];
  for (const id of await store.tripIds()) {
    const texts = await store.texts(id);
    if (texts.record === undefined) continue;
    const entry = state.trips[id];
    // In Recently deleted and never uploaded: it stays on this device, so nothing waits.
    if (isBinned(texts) && !entry?.uploaded) continue;
    trips.push({ changed: entry?.agreed?.local !== (await fingerprint(texts)), ...(entry?.account !== undefined && { account: entry.account }) });
  }
  return waitingTrips(trips, state.removals.filter((r) => r.account === email).length, email);
}
