import type { PoiCandidate } from "../domain";
import { candidateLabel } from "./poi-kind";

/**
 * A place's candidates as buttons, each naming the place after it: the same on its row of the
 * to-do list and in its log's edit form.
 */
export function CandidateChips({ candidates, disabled, onChoose }: { candidates: readonly PoiCandidate[]; disabled: boolean; onChoose: (providerId: string) => void }) {
  return (
    <>
      {candidates.map((c) => (
        <button key={c.providerId} type="button" className="secondary todo-candidate" disabled={disabled} onClick={() => { onChoose(c.providerId); }}>{candidateLabel(c)}</button>
      ))}
    </>
  );
}
