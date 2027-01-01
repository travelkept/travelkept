import { inMainlandChina } from "../domain";
import { currentMapLink } from "../platform";
import { useWords } from "./language-context";

/**
 * A link, not a button: it changes nothing in the trip, so it is never disabled, even while work
 * runs on the trip (spec/features/photo-import.md, "Dealing with the to-do list").
 */
export function OpenInMaps({ point, className }: { point: { lat: number; lng: number }; className: string }) {
  const words = useWords();
  const { href, newTab } = currentMapLink(point, inMainlandChina(point.lat, point.lng));
  return (
    <a className={className} href={href} {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{words.nearby.openInMaps}</a>
  );
}
