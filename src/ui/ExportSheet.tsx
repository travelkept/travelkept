import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { approximatePoint, privateCount, sharedPhotos, type Photo, type PlaceId, type ShareChoices, type TripContents, type TripId } from "../domain";
import { readShareChoices, readSharerName, saveShareChoices, saveSharerName, type TripStore } from "../storage";
import { coordinates } from "./edit-draft";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { SaveDownload } from "./open-trip";
import { estimateLine, privateLine, progressWords } from "./share-words";
import { Dialog } from "./TripDialogs";

/** What exporting a trip needs from the rest of the app; the composition root supplies it. */
export interface ShareServices {
  store: TripStore;
  writeCopy: (pixels: Blob, photo: Photo) => Promise<Blob>;
  /** Saves an export where this device keeps downloads. */
  saveDownload: SaveDownload;
  /** Whether the device's share sheet takes this file. */
  canShareFile: (file: File) => boolean;
  shareFile: (file: File) => Promise<"shared" | "cancelled">;
  /** Saving is how this platform exports, so a missing Share goes unsaid. */
  savesByDesign: () => boolean;
}

type Step =
  | { kind: "choose" }
  | { kind: "building"; done: number; total: number }
  | { kind: "ready"; file: File; share: boolean };

/**
 * "Export trip" (spec/features/trips.md, "Exporting a trip"): what the file will hold and the
 * choices, then its building, then Share or Save. Only building and saving are work on the trip, so
 * a sheet with its file ready holds nothing back.
 */
export function ExportSheet({ id, contents, fileName, services, track, onError, onClose }: {
  id: TripId;
  /** The trip's records, absent while the trip list is still reading them. Export needs no wait for them. */
  contents: TripContents | undefined;
  fileName: string;
  services: ShareServices;
  /** Counts work on this trip until it settles. */
  track: (work: Promise<void>) => Promise<void>;
  onError: (report: ErrorReport) => void;
  onClose: () => void;
}) {
  const { store } = services;
  const [choices, setChoices] = useState(() => readShareChoices(id));
  const [name, setName] = useState(readSharerName);
  const [estimate, setEstimate] = useState<{ photos: number; bytes: number }>();
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const building = useRef<AbortController>(undefined);
  const nameId = useId();
  // What opened the sheet, such as a row's menu button, gets the focus back.
  const [opener] = useState(() => document.activeElement);

  // Closing the sheet, or leaving the screen under it, stops the build.
  useEffect(() => () => {
    building.current?.abort();
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  }, [opener]);

  useEffect(() => {
    let live = true;
    store.exportEstimate(id, choices).then(
      (read) => { if (live) setEstimate(read); },
      (e: unknown) => { if (live) onError(errorReport("Couldn't work out the export's size", e)); },
    );
    return () => { live = false; };
  }, [store, id, choices, contents, onError]);

  /** Runs `save`, saying so when the device cannot keep what the sheet remembers. */
  const remember = (save: () => void) => {
    try {
      save();
    } catch (e) {
      onError(errorReport("Couldn't remember the export choices", e));
    }
  };
  const choose = (next: ShareChoices) => {
    setChoices(next);
    remember(() => { saveShareChoices(id, next); });
  };
  const areaOnly = (place: PlaceId, on: boolean) => {
    const next = new Set(choices.areaOnly);
    if (on) next.add(place);
    else next.delete(place);
    choose({ ...choices, areaOnly: next });
  };

  const build = () => {
    const controller = new AbortController();
    building.current = controller;
    const { signal } = controller;
    // Not known until the trip is read; the build's first report says it.
    const total = contents ? sharedPhotos(contents, choices).length : 0;
    setStep({ kind: "building", done: 0, total });
    const made = store.exportShared(id, {
      choices,
      sharedBy: name,
      rewrite: services.writeCopy,
      signal,
      onProgress: (done, of) => { if (!signal.aborted) setStep({ kind: "building", done, total: of }); },
    });
    // The trip is free as soon as the sheet closes, though a read the build started may still wait.
    const stopped = new Promise<undefined>((resolve) => { signal.addEventListener("abort", () => { resolve(undefined); }); });
    void track(
      Promise.race([made, stopped]).then(
        (zip) => {
          if (!zip || signal.aborted) return;
          const file = new File([zip], fileName, { type: "application/zip" });
          setStep({ kind: "ready", file, share: services.canShareFile(file) });
        },
        (e: unknown) => {
          if (signal.aborted) return;
          onError(errorReport("Couldn't export the trip", e));
          setStep({ kind: "choose" });
        },
      ),
    );
  };

  // Saving is the last step, so the sheet goes; the save stays the trip's work until it ends.
  const save = (file: File) => {
    void track(services.saveDownload(file.name, file)).catch((e: unknown) => { onError(errorReport("Couldn't export the trip", e)); });
    onClose();
  };
  // Called straight from the tap, which the browser's share sheet needs.
  const share = (file: File) => {
    services.shareFile(file).catch(() => {
      // Whatever refused it, Save still works (spec/features/trips.md, "Share or save").
      setStep({ kind: "ready", file, share: false });
    });
  };

  const actions = step.kind === "choose" ? (
    <>
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="primary" onClick={build}>Export</button>
    </>
  ) : step.kind === "building" ? (
    <button type="button" className="secondary" onClick={onClose}>Cancel</button>
  ) : (
    <>
      {step.share && <button type="button" className="primary share-first" onClick={() => { share(step.file); }}>Share</button>}
      <button type="button" className={step.share ? "secondary" : "primary"} onClick={() => { save(step.file); }}>Save</button>
      <button type="button" className="quiet" onClick={onClose}>Close</button>
    </>
  );

  return createPortal(
    <Dialog title="Export trip" onClose={onClose} actions={actions}>
      {step.kind === "choose" && (
        <div className="export-choices">
          <div>
            <p>Trip data and reduced photos. No originals.</p>
            {estimate && <p className="summary-title">{estimateLine(estimate.photos, estimate.bytes)}</p>}
          </div>
          <div>
            <label className="check-row">
              <input type="checkbox" role="switch" checked={choices.leaveOutPrivate} onChange={(e) => { choose({ ...choices, leaveOutPrivate: e.target.checked }); }} />
              Leave out private
            </label>
            {contents && <p className="field-note">{privateLine(privateCount(contents))}</p>}
          </div>
          {contents !== undefined && contents.places.length > 0 && (
            <fieldset className="area-only">
              <legend>Show as area only</legend>
              {contents.places.map((place) => {
                // An unnamed place is told apart by its rounded point, so the exact one is not shown.
                const rough = approximatePoint(place);
                return (
                  <label key={place.id} className="check-row">
                    <input type="checkbox" checked={choices.areaOnly.has(place.id)} onChange={(e) => { areaOnly(place.id, e.target.checked); }} />
                    {place.name ?? coordinates(rough.lat, rough.lng)}
                  </label>
                );
              })}
            </fieldset>
          )}
          <p className="field-note">Positions already placed on photos travel with them, unless the place is area only. Your location history is never in the file.</p>
          <div className="add-place-row export-name">
            <label htmlFor={nameId}>Your name (optional)</label>
            <input
              id={nameId}
              value={name}
              onChange={(e) => {
                const typed = e.target.value;
                setName(typed);
                remember(() => { saveSharerName(typed); });
              }}
            />
          </div>
        </div>
      )}
      {step.kind === "building" && <p className="import-count" role="status">{progressWords(step.done, step.total)}</p>}
      {step.kind === "ready" && (
        <>
          <p className="summary-aside">{`${step.file.name} is ready.`}</p>
          {!step.share && !services.savesByDesign() && <p className="summary-note">This browser can't share this file. Save it, then send it from your files.</p>}
        </>
      )}
    </Dialog>,
    document.body,
  );
}
