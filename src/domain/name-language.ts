/**
 * Which names the map's labels and the looked-up places are given in (spec/features/map.md, "Labels
 * in the local language"): "local", each thing's own, as on signs. A type rather than nothing, so a
 * later choice (spec/open-questions.md, "Another language for place names") widens it and the type
 * checker points at everything that has to handle it.
 */
export type NameLanguage = "local";
