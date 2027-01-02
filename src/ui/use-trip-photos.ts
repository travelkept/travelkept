/** A trip's photos filling in after it opens (spec/features/timeline.md, "Photos at both sizes"). */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { timeline, type Photo, type PhotoId, type TripContents } from "../domain";
import type { TripStore } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import type { TripUrls } from "./open-trip";
import { gathered, PhotoLoader, type PhotoResult } from "./photo-loader";
import { coversFirst, photosByLog, type PhotoUrls } from "./shown-photos";
import { currentWords } from "./current-words";

/** How long photos that arrived are gathered before the trip is drawn with them. */
const ARRIVALS_MS = 100;

/** The order photos are read in while nothing in view asks otherwise: every log's cover, then the rest. */
function loadingOrder(contents: TripContents, photos: readonly Photo[]): Photo[] {
  const byLog = photosByLog(contents.photos, {}, new Set(contents.photos.map((p) => p.id)));
  const logs = timeline(contents.logs).flatMap((day) => day.entries.map((e) => byLog[e.log.id] ?? []));
  const wanted = new Map(photos.map((p) => [p.id, p]));
  const chosen = new Set([...contents.logs, ...(contents.groups ?? [])].flatMap((i) => i.cover ?? []));
  return [...new Set(coversFirst(logs, chosen))].flatMap((id) => wanted.get(id) ?? []);
}

/**
 * `held` are the URLs the page already has, from imports and edits, which are not read again.
 * Gives the URLs of all of them and of those read since, which are still loading, and how to ask
 * for some first.
 */
export function useTripPhotos(store: TripStore, contents: TripContents, held: PhotoUrls, urls: TripUrls, onError: (report: ErrorReport) => void) {
  const [read, setRead] = useState<{ urls: PhotoUrls; without: ReadonlySet<PhotoId> }>({ urls: {}, without: new Set() });
  const reader = useRef<(photo: Photo) => Promise<Blob | undefined>>(undefined);
  const loader = useRef<PhotoLoader>(undefined);
  // Once for this opening of the trip: photos tried again after a sync would repeat it.
  const told = useRef(false);
  const report = useRef(onError);
  report.current = onError;

  // Layout effects, so the queue is there before the cards' effects ask for their photos first.
  useLayoutEffect(() => {
    const arrivals = gathered<[PhotoId, PhotoResult]>(ARRIVALS_MS, (batch) => {
      setRead((was) => {
        const next = { urls: { ...was.urls }, without: new Set(was.without) };
        for (const [got, r] of batch) {
          if ("url" in r) next.urls[got] = r.url;
          else next.without.add(got);
        }
        return next;
      });
    });
    const onResult = (id: PhotoId, result: PhotoResult) => {
      if ("failed" in result && !told.current) {
        told.current = true;
        const what = currentWords().errors.loadPhotos;
        report.current(errorReport(what, result.failed, what));
      }
      arrivals.add([id, result]);
    };
    const made = new PhotoLoader((photo) => reader.current?.(photo) ?? Promise.resolve(undefined), urls, onResult);
    loader.current = made;
    return () => {
      made.stop();
      arrivals.stop();
    };
  }, [urls]);
  // A new reader for each version of the photos, since a sync or a correction writes and renames files.
  useLayoutEffect(() => {
    reader.current = store.photoReader(contents.trip.id);
    const queued = loadingOrder(contents, contents.photos.filter((p) => held[p.id] === undefined));
    loader.current?.queue(queued);
    // A copy that did not load is read again, as after a sync brought it, and is loading meanwhile.
    const again = new Set(queued.map((p) => p.id));
    setRead((was) => [...was.without].some((id) => again.has(id)) ? { ...was, without: new Set([...was.without].filter((id) => !again.has(id))) } : was);
  }, [contents.photos]);

  const all = useMemo(() => ({ ...read.urls, ...held }), [read.urls, held]);
  const loading = useMemo(
    () => new Set(contents.photos.map((p) => p.id).filter((id) => all[id] === undefined && !read.without.has(id))),
    [contents.photos, all, read.without],
  );
  const prefer = useCallback((ids: readonly PhotoId[]) => { loader.current?.prefer(ids); }, []);
  return { urls: all, loading, prefer };
}
