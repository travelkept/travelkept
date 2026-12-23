import type { ReactNode } from "react";

/**
 * The stops of an expanded group, marked as its own: on a phone with a bracket under their row
 * that carries the group's name, on a desktop indented beside a line. Where the name stands is
 * this component and the `.group-bracket` rules alone.
 */
export function GroupStops({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="group-stops">
      {children}
      <span className="group-bracket" aria-hidden="true">{name}</span>
    </div>
  );
}
