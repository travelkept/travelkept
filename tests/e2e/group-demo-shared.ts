import { type Page } from "@playwright/test";
import { groupCard } from "./group-helpers";

// Steps shared by both-group-demo.spec.ts and one-group-demo.spec.ts.

// Groups in the read-only view (spec/features/timeline.md, "Read-only view": "Groups show as in the
// trip, and expanding and opening them and their photo viewer work as usual"; no grouping logs, no changing a group;
// a long press or a right click on a card does nothing of the app's own; spec/features/photo-import.md,
// "Stops of a group": "The read-only view and the demo show the usual rows"). The demo trip
// (tests/demo-trip.ts, `/?demo`) has on Day 1, in Nara, the group "Tōdai-ji" over two logs with
// photos, "Tōdai-ji Nandaimon" and "Tōdai-ji Great Buddha Hall", each at its own place.

export const todaiji = (page: Page) => groupCard(page, "Tōdai-ji");
