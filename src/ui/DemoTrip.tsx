import { useMemo, useState } from "react";
import { placesToCheck, placesToFind, placesToName, type LogId } from "../domain";
import { ReadOnlyCameraClocks } from "./CameraClock";
import { useCardSize } from "./card-size-setting";
import type { ErrorReport } from "./ErrorNotice";
import { ShareButton, sharingLayers, type Sharing } from "./ShareImage";
import { TodoList, todoCount } from "./TodoList";
import type { PageLayer } from "./history-layers";
import { useWords } from "./language-context";
import { useSettings } from "./SettingsSheet";
import { TripScreen, type ScreenControls, type TripView } from "./TripScreen";
import { closesDialogFirst, useTodoAway } from "./use-todo-away";

/**
 * The made-up trip, read-only: the timeline and map, and the to-do list for reading, with no
 * action on its rows (spec/features/map.md, "Places without a point": the demo shows the group
 * without its button). Its photos name no camera, so that group is empty; it has a place waiting
 * for a name, shown without its buttons. Its rows show their logs, and back works on the list as
 * on a stored trip (spec/features/timeline.md, "Read-only view").
 */
export function DemoTrip({ trip, onError }: { trip: TripView; onError: (report: ErrorReport) => void }) {
  const words = useWords();
  const cardSize = useCardSize();
  const settings = useSettings(onError, { lookup: false });
  const [showTodo, setShowTodo] = useState(false);
  const [sharing, setSharing] = useState<Sharing>();
  const toFind = useMemo(() => placesToFind(trip), [trip]);
  // The demo holds photos by log, so the places to name are worked out from those.
  const toName = useMemo(
    () => placesToName({ places: trip.places, logs: trip.logs, photos: Object.entries(trip.photos).flatMap(([logId, shown]) => (shown ?? []).map(() => ({ logId: logId as LogId }))) }),
    [trip],
  );
  // As the stored trip counts it, places to check included (spec/features/photo-import.md, "Places to check").
  const toCheck = useMemo(
    () => new Set(placesToCheck({ places: trip.places, logs: trip.logs, photos: Object.entries(trip.photos).flatMap(([logId, shown]) => (shown ?? []).map(() => ({ logId: logId as LogId }))) }).map((c) => c.place.id)),
    [trip],
  );
  const todo = todoCount(trip.logs, trip.photos, new Set(toName.map((p) => p.id)), new Set(), toCheck);
  // Nothing a read-only trip opens takes the kept step away.
  const { away, setAway, memory } = useTodoAway(showTodo, false);
  const openTodoList = () => {
    setAway(false);
    setShowTodo(true);
  };
  const closeLayer = (layer: PageLayer) => {
    if (layer === "share" || layer === "share-layout") {
      setSharing(layer === "share" ? undefined : {});
      return true;
    }
    if (layer === "settings") {
      settings.close();
      return true;
    }
    if (closesDialogFirst()) return false;
    if (away) {
      openTodoList();
      return false;
    }
    setShowTodo(false);
    return true;
  };
  return (<>
    <TripScreen
      trip={trip}
      cardSize={cardSize}
      menu={() => (<>
        <ShareButton trip={trip} onError={onError} sharing={sharing} onSharing={setSharing} />
        <ReadOnlyCameraClocks cameras={[]} more={[{ ...settings.item, separated: true }]} />
      </>)}
      tools={todo > 0 && <button type="button" className="todo-button" onClick={openTodoList}>{words.trip.toDoCount(todo)}</button>}
      layers={{ below: showTodo || away ? ["todo"] : [], above: sharingLayers(sharing), top: settings.open ? ["settings"] : [], close: closeLayer, onBackClosed: () => undefined }}
      panel={showTodo ? (controls: ScreenControls) => (
        <TodoList
          tripName={trip.name}
          logs={trip.logs}
          places={trip.places}
          toName={toName}
          toFind={toFind}
          photos={trip.photos}
          cameraRows={[]}
          locations="lost-on-this-device"
          onView={controls.viewRun}
          memory={memory}
          picking={controls.picking}
          onShow={(logId) => {
            setShowTodo(false);
            setAway(true);
            controls.show(logId);
          }}
          onBack={() => { setShowTodo(false); }}
        />
      ) : undefined}
    />
    {settings.dialog}
  </>);
}
