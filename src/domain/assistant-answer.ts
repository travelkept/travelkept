/**
 * Reading what an assistant answered, shared by the two sheets that ask one (spec/features/map.md,
 * "Finding points with an assistant"; spec/features/photo-import.md, "Naming places with an
 * assistant"): both accept an array wrapped in prose or a code fence, and differ only in what
 * counts as an answer.
 */
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A string with something in it, trimmed; anything else is nothing. */
export const nonEmpty = (v: unknown): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

export function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The first array inside prose or a code fence that holds something `isAnswer` accepts. */
export function arrayIn(text: string, isAnswer: (v: unknown) => boolean): unknown[] | undefined {
  for (let start = text.indexOf("["); start >= 0; start = text.indexOf("[", start + 1)) {
    const end = closing(text, start);
    if (end < 0) continue;
    const value = parse(text.slice(start, end + 1));
    if (Array.isArray(value) && value.some(isAnswer)) return value as unknown[];
  }
  return undefined;
}

/** Where the bracket at `start` closes, brackets inside strings not counting; -1 when it does not. */
function closing(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return i;
  }
  return -1;
}
