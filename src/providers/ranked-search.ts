/**
 * What the user is shown of a place search (spec/features/map.md, "By name"): the text is also
 * searched for in the other Chinese script, the answers are joined, and with a bias the results
 * around it come first. It wraps any place search, so the end-to-end fake goes through it as
 * Photon does.
 */
import { nearBias } from "../domain";
import type { PlaceResult, PlaceSearch } from "./place-search";
import { scriptVariants } from "./script-variants";

/** About as many suggestions as fit under the field on a phone. */
const SHOWN = 7;

/**
 * The answers one after another, the typed text's first, each place once. When the typed text's
 * answer would fill the list, its last place goes to the other's best result, so a place known
 * only in the other script is still shown.
 */
function join(answers: readonly (readonly PlaceResult[])[]): PlaceResult[] {
  const [typed = [], ...others] = answers;
  const typedIds = new Set(typed.map((r) => r.id));
  const othersAdd = others.flat().some((r) => !typedIds.has(r.id));
  const joined = new Map<string, PlaceResult>();
  for (const result of [...(othersAdd ? typed.slice(0, SHOWN - 1) : typed), ...others.flat()]) {
    if (!joined.has(result.id)) joined.set(result.id, result);
  }
  return [...joined.values()];
}

/**
 * Near results first, then the rest; when near ones would fill the list, its last place goes to
 * the best result elsewhere, since a bias only ranks and a place elsewhere is still found.
 */
function nearFirst(results: readonly PlaceResult[], bias: { lat: number; lng: number }): PlaceResult[] {
  const near = results.filter((r) => nearBias(bias, r));
  const far = results.filter((r) => !nearBias(bias, r));
  const nearShown = far.length > 0 ? near.slice(0, SHOWN - 1) : near;
  return [...nearShown, ...far];
}

export function rankedSearch(inner: PlaceSearch): PlaceSearch {
  return {
    async search(text, options, signal) {
      const settled = await Promise.allSettled(scriptVariants(text).map((variant) => inner.search(variant, options, signal)));
      const answers = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
      const joined = join(answers);
      // A failure is never taken for "nothing found": with nothing to show, the first failure is
      // the answer (the typed text's when it failed, so an abort stays an abort).
      const failed = settled.find((s) => s.status === "rejected");
      if (joined.length === 0 && failed) throw failed.reason;
      return (options.bias ? nearFirst(joined, options.bias) : joined).slice(0, SHOWN);
    },
  };
}
