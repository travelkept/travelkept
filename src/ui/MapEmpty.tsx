import { useWords } from "./language-context";

/** The note a map shows while its trip has no places yet. */
export function MapEmpty() {
  const words = useWords();
  return (
    <p className="map-empty">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
        <circle cx="12" cy="10" r="2.3" />
      </svg>
      {words.map.empty}
    </p>
  );
}
