/**
 * A point of interest's kind in words, from the provider's tag ("amenity=cafe" is "Café"). The
 * data keeps the tag (spec/features/map.md, "Points of interest need no key"); the words belong to
 * the screen. A few kinds have a word of their own; any other is its tag's value put into words,
 * so a kind nobody listed still reads as a kind.
 */
const WORDS: Record<string, string> = {
  "amenity=cafe": "Café",
  "railway=station": "Station",
  "public_transport=station": "Station",
  "building=train_station": "Station",
};

export function poiKind(tag: string): string {
  const known = WORDS[tag];
  if (known) return known;
  const [key = "", value = ""] = tag.split("=");
  // "yes" says only that the thing is one of its key ("shop=yes"), so the key is the word.
  const words = (value === "yes" || value === "" ? key : value).replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * "Ximen Station · Station · 18 m": a candidate as its button reads. The distance and its unit are
 * joined by a no-break space, so a long name wrapping never leaves "m" alone on a line.
 */
export function candidateLabel(c: { name: string; tag: string; distanceMeters: number }): string {
  return `${c.name} · ${poiKind(c.tag)} · ${String(Math.round(c.distanceMeters))}\u00a0m`;
}
