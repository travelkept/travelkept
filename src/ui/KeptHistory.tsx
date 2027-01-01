/**
 * The location history kept on this device for a trip, as the screens show and forget it
 * (spec/features/location-history.md, "What is kept", "The result").
 */
import { useState } from "react";
import type { KeptRead } from "../storage";
import { ErrorDetails, errorReport, type ErrorReport } from "./ErrorNotice";
import { formatKeptDays, formatTripSpan } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";
import { Dialog } from "./TripDialogs";
import { KEPT_UNREADABLE } from "./summary-lines";

/** Forgets the kept history; gives what to say when that failed. */
export type Forget = () => Promise<ErrorReport | undefined>;

export function KeptError({ report }: { report: ErrorReport }) {
  return (
    <div className="not-imported" role="alert">
      <p>{report.summary}</p>
      <ErrorDetails report={report} />
    </div>
  );
}

/** The trip menu item's label for what is kept. */
export function keptLabel(kept: KeptRead, language: Language): string {
  const words = wordsFor(language);
  if (!kept.ok) return words.trip.keptHistory(words.trip.keptUnreadable);
  // `formatKeptDays` writes English only until the location history has its Chinese.
  const days = language === "en" ? formatKeptDays(kept.kept.days) : kept.kept.days.map((d) => formatTripSpan(language, d.first, d.last)).join("、");
  return words.trip.keptHistory(days);
}

export function KeptHistoryDialog({ kept, busy, onForget, onClose }: {
  kept: KeptRead;
  /** The trip has work running, so forgetting waits. */
  busy: boolean;
  onForget: Forget;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState<ErrorReport>();
  const forget = () => {
    void onForget().then((report) => {
      if (report) setFailed(report);
      else onClose();
    });
  };
  return (
    <Dialog
      title="Location history"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="secondary" onClick={onClose}>{kept.ok ? "Keep it" : "Close"}</button>
          <button type="button" className="primary" disabled={busy} onClick={forget}>Forget it</button>
        </>
      }
    >
      {kept.ok ? (
        <p className="summary-aside">
          {`Location history kept on this device for ${formatKeptDays(kept.kept.days)}. Photos you import into this trip later are placed from it. It stays on this device: it is not in the trip's file, not synced to Drive and not shared.`}
        </p>
      ) : (
        <KeptError report={errorReport(KEPT_UNREADABLE, kept.error)} />
      )}
      {failed && <KeptError report={failed} />}
    </Dialog>
  );
}
