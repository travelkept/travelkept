import type { ReactNode } from "react";
import type { GroupId } from "../domain";

/**
 * The stops of an expanded group, marked as its own: on a phone with a thin line under their row,
 * on a desktop indented beside a line. `data-stops` is how the day heading tells whose stops are
 * in view.
 */
export function GroupStops({ group, children }: { group: GroupId; children: ReactNode }) {
  return <div className="group-stops" data-stops={group}>{children}</div>;
}
