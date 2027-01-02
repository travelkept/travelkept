import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { groupNameChoices, type Log, type PoiCandidate, type TripContents } from "../domain";
import { middleOf } from "./group-views";
import { useWords } from "./language-context";
import { NearbyStatus, useNearbyLookup } from "./NearbyPlaces";
import { Dialog } from "./TripDialogs";

/**
 * Naming a group, when it is made and when it is renamed (spec/features/timeline.md, "Groups",
 * "The dialog"): a name field, and names to pick from the stops' places and from one lookup around
 * the middle of them.
 */
export function GroupNameDialog({ title, action, initial = "", contents, stops, nearby, waiting, saving, onSave, onCancel, children }: {
  title: string;
  /** The button that saves. */
  action: string;
  initial?: string;
  contents: TripContents;
  stops: readonly Log[];
  nearby: (point: { lat: number; lng: number }, signal: AbortSignal) => Promise<PoiCandidate[]>;
  /** The trip has work running. */
  waiting: boolean;
  saving: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const words = useWords().groups;
  const [name, setName] = useState(initial);
  const fieldId = useId();
  const { lookup, look } = useNearbyLookup(nearby);
  // Where to look, as the dialog opened: the lookup is made once, whatever the trip does meanwhile.
  const [point] = useState(() => middleOf(stops.flatMap((s) => contents.places.filter((p) => p.id === s.placeId))));
  const [ask] = useState(() => look);
  useEffect(() => {
    if (!point) return;
    // Deferred, so that React's trial run of the effect in development asks the service nothing.
    const timer = setTimeout(() => { void ask(point); }, 0);
    return () => { clearTimeout(timer); };
  }, [point, ask]);
  const choices = groupNameChoices(contents, stops, lookup.kind === "found" ? lookup.candidates : []);
  const canSave = name.trim() !== "" && !waiting && !saving;
  const save = () => { if (canSave) onSave(name); };

  return createPortal(
    <Dialog
      title={title}
      onClose={() => { if (!saving) onCancel(); }}
      actions={
        <>
          <button type="button" className="secondary" disabled={saving} onClick={onCancel}>{words.cancel}</button>
          <button type="button" className="primary" disabled={!canSave} onClick={save}>{action}</button>
        </>
      }
    >
      {children}
      <div className="add-place-row">
        <label htmlFor={fieldId}>{words.name}</label>
        <input id={fieldId} className="group-name" value={name} autoFocus onChange={(e) => { setName(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") save(); }} />
      </div>
      {choices.length > 0 && (
        <div className="todo-actions">
          {choices.map((choice) => <button key={choice} type="button" className="secondary group-choice" disabled={saving} onClick={() => { setName(choice); }}>{choice}</button>)}
        </div>
      )}
      <NearbyStatus lookup={lookup} saysNone={false} />
    </Dialog>,
    document.body,
  );
}
