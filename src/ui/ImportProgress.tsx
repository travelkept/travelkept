import { useWords } from "./language-context";

/** What an import is doing, shown where the timeline would be (spec/features/timeline.md, "Adding to a trip"). */
export type ImportStage = { kind: "reading"; done: number; total: number } | { kind: "placing" } | { kind: "naming" } | { kind: "history" };

/**
 * Takes the empty panel's place, or the cards', while photos import: how many files are done, then
 * "Placing photos…" while the photos are placed and saved, then "Naming places…" while names are
 * looked up for the new places. A location history import (spec/features/location-history.md,
 * "What the app does") says "Reading location history…" for its reading and placing, then names
 * places as an import does. Styled as the empty panel, so the screen
 * measures and places it as it does that. The heading is the polite live region, so the change of
 * phase is announced without every count being.
 */
export function ImportProgress({ stage }: { stage: ImportStage }) {
  const words = useWords().importSummary;
  const reading = stage.kind === "reading";
  return (
    <section className="empty-panel import-progress">
      <h2 id="import-progress-title" aria-live="polite">{{ reading: words.stageReading, placing: words.stagePlacing, naming: words.stageNaming, history: words.stageHistory }[stage.kind]}</h2>
      {reading && <p className="import-count">{words.progress(stage.done, stage.total)}</p>}
      {/* No value while placing: how long that takes is not known. */}
      <progress aria-labelledby="import-progress-title" max={reading ? stage.total : undefined} value={reading ? stage.done : undefined} />
    </section>
  );
}
