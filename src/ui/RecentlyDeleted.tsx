import { useState } from "react";
import { daysLeft, type TripId } from "../domain";
import type { DeletedTrip, TripStore } from "../storage";
import { currentWords } from "./current-words";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { formatTripSpan } from "./format";
import { useLanguage, useWords } from "./language-context";
import { refusalReport } from "./refusal";
import { DeleteForGoodDialog } from "./TripDialogs";
import { useCovers } from "./use-covers";

/** Trips whose time of deletion cannot be read have none to order by, so they come last. */
const deletedAt = (t: DeletedTrip) => ("error" in t.deleted ? -Infinity : t.deleted.deletedAt);

/**
 * Recently deleted (spec/features/trips.md, "Deleting a trip"): the deleted trips, most recently
 * deleted first, each to restore or to remove for good.
 */
export function RecentlyDeleted({ trips, store, synced, keptFrom, busyTrip, onRestore, onDeleteNow, onBack, onError }: {
  trips: DeletedTrip[];
  store: TripStore;
  /** Whether removing the trip for good reaches Drive, which the confirm's words go by. */
  synced: (id: TripId) => boolean;
  /** The other account whose Drive has the trip, undefined for none. */
  keptFrom: (id: TripId) => string | undefined;
  busyTrip: (id: TripId) => boolean;
  /** Both report their own failures. */
  onRestore: (id: TripId) => Promise<void>;
  onDeleteNow: (id: TripId) => Promise<void>;
  onBack: () => void;
  onError: (report: ErrorReport) => void;
}) {
  const words = useWords();
  // The trip the confirm is for, its name absent for a trip that cannot be read.
  const [asking, setAsking] = useState<{ id: TripId; name: string | undefined; kept: boolean } | undefined>();
  const covers = useCovers(trips, store, onError);
  // The confirm says whether a location history goes with the trip, so that is asked first. A
  // file that cannot be read is still one that goes.
  const askDeleteNow = (id: TripId, name: string | undefined) => {
    void store.keptHistory(id).then((kept) => { setAsking({ id, name, kept: kept !== undefined }); });
  };
  const ordered = [...trips].sort((a, b) => deletedAt(b) - deletedAt(a) || (a.id < b.id ? -1 : 1));

  return (
    <main className="trip-list">
      <button type="button" className="back-to-list" onClick={onBack}>{words.trip.back}</button>
      <h1 className="bin-heading">{words.newTrip.recentlyDeleted}</h1>
      <ul className="trip-rows">
        {ordered.map((t) => (
          <Entry
            key={t.id}
            trip={t}
            cover={covers[t.id]}
            busy={busyTrip(t.id)}
            onRestore={() => { void onRestore(t.id); }}
            onDeleteNow={() => { askDeleteNow(t.id, "summary" in t ? t.summary.name : undefined); }}
          />
        ))}
      </ul>
      {asking && (
        <DeleteForGoodDialog
          name={asking.name}
          synced={synced(asking.id)}
          from={keptFrom(asking.id)}
          kept={asking.kept}
          busy={busyTrip(asking.id)}
          onCancel={() => { setAsking(undefined); }}
          onDelete={() => { void onDeleteNow(asking.id).then(() => { setAsking(undefined); }); }}
        />
      )}
    </main>
  );
}

function Entry({ trip, cover, busy, onRestore, onDeleteNow }: {
  trip: DeletedTrip;
  cover: string | undefined;
  busy: boolean;
  onRestore: () => void;
  onDeleteNow: () => void;
}) {
  const words = useWords();
  const language = useLanguage();
  const unread = "error" in trip ? refusalReport(currentWords().errors.tripSubject(trip.id), currentWords().errors.tripSubject(trip.id), trip.error) : undefined;
  const summary = "summary" in trip ? trip.summary : undefined;
  const { deleted } = trip;
  // A file from a newer version is never rewritten, so there is no restoring from it.
  const newer = "error" in deleted && deleted.error.reason === "newer-version";

  return (
    <li className={unread ? "trip-row binned unread" : "trip-row binned"}>
      {cover ? <img className="trip-cover" src={cover} alt="" /> : <span className="trip-cover" aria-hidden="true" />}
      <div className="trip-row-text">
        {summary ? (
          <>
            <span className="trip-row-name">{summary.name}</span>
            <span className="trip-row-meta">{summary.firstDay !== undefined && summary.lastDay !== undefined ? formatTripSpan(language, summary.firstDay, summary.lastDay) : words.list.noLogs}</span>
          </>
        ) : (
          <span className="trip-row-name">{words.list.unreadable}</span>
        )}
        {unread && (
          <>
            <span className="trip-row-meta" role="alert">{unread.summary}</span>
            <ErrorDetails report={unread} />
          </>
        )}
        <When deleted={deleted} id={trip.id} />
      </div>
      <div className="bin-actions">
        {!newer && <button type="button" className="secondary" disabled={busy} onClick={onRestore}>{words.bin.restore}</button>}
        <button type="button" className="secondary" disabled={busy} onClick={onDeleteNow}>{words.tripDialogs.deleteNow}</button>
      </div>
    </li>
  );
}

/** How long the trip has left, or why that cannot be said. */
function When({ deleted, id }: { deleted: DeletedTrip["deleted"]; id: TripId }) {
  const words = useWords();
  if (!("error" in deleted)) {
    const left = daysLeft(deleted, Date.now());
    return <span className="trip-row-meta">{words.bin.daysLeft(left)}</span>;
  }
  const failed = currentWords().errors.readDeletedWhen(id);
  const newer = deleted.error.reason === "newer-version";
  const report = newer ? refusalReport(currentWords().errors.tripSubject(id), failed, deleted.error, "restore") : errorReport(failed, deleted.error.detail);
  return (
    <>
      <span className="trip-row-meta">{newer ? report.summary : words.bin.deletedAtUnknown}</span>
      <ErrorDetails report={report} />
    </>
  );
}
