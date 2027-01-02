import { formatMetres } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

/** Stations come under several tags, and read as one kind. */
const SAME: Record<string, string> = { "building=train_station": "station" };

/**
 * A point of interest's kind in words, from the provider's tag ("amenity=cafe" is "Café"). The
 * data keeps the tag (spec/features/map.md, "Points of interest need no key"); the words belong to
 * the screen. A kind the catalogue names has that word. Any other is, in English, its tag's value
 * put into words, so a kind nobody listed still reads as a kind, and in Chinese, where a tag
 * cannot be put into words, the word for its key.
 */
export function poiKind(language: Language, tag: string): string {
  const kinds: Partial<Record<string, string>> = wordsFor(language).poiKinds;
  const [key = "", value = ""] = tag.split("=");
  // "yes" says only that the thing is one of its key ("shop=yes"), so the key is the word.
  const bare = value === "yes" || value === "" ? key : value;
  const known = kinds[SAME[tag] ?? bare];
  if (known) return known;
  if (language !== "en") return kinds[key] ?? kinds.amenity ?? "";
  const words = bare.replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * "Ximen Station · Station · 18 m": a candidate as its button reads. The distance and its unit are
 * joined by a no-break space, so a long name wrapping never leaves "m" alone on a line.
 */
export function candidateLabel(language: Language, c: { name: string; tag: string; distanceMeters: number }): string {
  return `${c.name} · ${poiKind(language, c.tag)} · ${formatMetres(language, c.distanceMeters)}`;
}
