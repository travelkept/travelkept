import { formatDistance } from "./format";
import type { Language } from "./language";
import { wordsFor } from "./words";

/**
 * A point of interest's kind in words, from the provider's tag ("amenity=cafe" is "Café"). The
 * data keeps the tag (spec/features/map.md, "Points of interest need no key"); the words belong to
 * the screen, and the catalogue holds the common kinds. In English any other is its tag's value put
 * into words, so a kind nobody listed still reads as a kind. A tag's value is English, so in another
 * language an unlisted kind is named after its key instead.
 */
export function poiKind(tag: string, language: Language = "en"): string {
  const { kinds, keys }: { kinds: Partial<Record<string, string>>; keys: Partial<Record<string, string>> & { other: string } } = wordsFor(language).poi;
  const known = kinds[tag];
  if (known) return known;
  const [key = "", value = ""] = tag.split("=");
  if (language !== "en") return keys[key] ?? keys.other;
  // "yes" says only that the thing is one of its key ("shop=yes"), so the key is the word.
  const words = (value === "yes" || value === "" ? key : value).replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * "Ximen Station · Station · 18 m": a candidate as its button reads. The distance and its unit are
 * joined by a no-break space, so a long name wrapping never leaves "m" alone on a line.
 */
export function candidateLabel(c: { name: string; tag: string; distanceMeters: number }, language: Language = "en"): string {
  return `${c.name} · ${poiKind(c.tag, language)} · ${formatDistance(language, c.distanceMeters).replace(" ", "\u00a0")}`;
}
