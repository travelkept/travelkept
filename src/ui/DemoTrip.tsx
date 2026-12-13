import { useMemo, useState } from "react";
import { placesToFind } from "../domain";
import { ReadOnlyCameraClocks } from "./CameraClock";
import { TodoList, todoCount } from "./TodoList";
import { TripScreen, type TripView } from "./TripScreen";

/**
 * The made-up trip, read-only: the timeline and map, and the to-do list for reading, with no
 * action on its rows (spec/features/map.md, "Places without a point": the demo shows the group
 * without its button). Its photos name no camera and no place waits for a name, so those groups
 * are empty.
 */
export function DemoTrip({ trip }: { trip: TripView }) {
  const [showTodo, setShowTodo] = useState(false);
  const toFind = useMemo(() => placesToFind(trip), [trip]);
  const todo = todoCount(trip.logs, trip.photos, new Set(), new Set());
  return (
    <TripScreen
      trip={trip}
      menu={<ReadOnlyCameraClocks cameras={[]} />}
      tools={todo > 0 && <button type="button" className="todo-button" onClick={() => { setShowTodo(true); }}>{`To do · ${String(todo)}`}</button>}
      panel={showTodo ? (
        <TodoList
          tripName={trip.name}
          logs={trip.logs}
          places={trip.places}
          toName={[]}
          toFind={toFind}
          photos={trip.photos}
          cameraRows={[]}
          locations="lost-on-this-device"
          onBack={() => { setShowTodo(false); }}
        />
      ) : undefined}
    />
  );
}
