import { expect, test, type Locator, type Page } from "@playwright/test";
import { zhHant as zh } from "../../src/ui/words/zh-hant";
import { answerSearches, kiyomizu } from "./add-place-helpers";
import { logById, storeTrip, type StoredTripJson } from "./card-helpers";
import { fixtureBytes, sha256 } from "./import-helpers";
import { expectFits, expectNoEnglish, inChinese } from "./language-helpers";
import { circleAt, stroke } from "./lasso-helpers";
import { lane, tripOf } from "./lookup-names-shared";
import { isPhone } from "./map-helpers";
import { mergeTrip, type MergeTrip } from "./merge-helpers";
import { answerWhatIsAt, arashiyamaUdon, longPressAt, rightClickAt, shot } from "./pick-helpers";
import { poiFromStart } from "./poi-helpers";

// The second batch of the interface in Traditional Chinese (spec/platform.md, "The interface
// language"): editing a log, the place dialogs and "Add a place", the assistant sheets, choosing,
// merging and deleting logs, and pin cards with the map's menu. Each is asked for with
// "?lang=zh-TW" once and kept for the visit. Screens are reached by their structure or their
// Chinese names. What another part translates (the to-do list, groups' cards) is scanned around.
test.use({ timezoneId: "Asia/Shanghai" });

/** The user's own words in the trips here, longest first, and the files chosen for them. */
const userWords = {
  allow: [
    "Shanghai merges", "Shanghai lookups", "Dumpling shop", "Morning walk", "Zigzag bridge", "Lunch nearby", "Lantern Shop", "Old Town",
    "Yu Garden", "Teahouse", "The Bund", /[\w-]+\.(jpg|txt)/g,
  ],
};

const yuName = "Yu Garden";

/**
 * merge-helpers.ts's Shanghai day with: the teahouse unnamed and 2 km west of Yu Garden; Yu
 * Garden's 12:00 log moved to a place of its own, so that merging it away loses its name; and
 * two photos with the content of fixture files, so that adding those files says where they are.
 */
const trip: MergeTrip = {
  ...mergeTrip,
  places: [
    ...mergeTrip.places.map((p) => (p.id === "tea" ? { id: "tea", lat: 31.2272, lng: 121.47, source: "search" } : p)),
    { id: "solo", lat: 31.218, lng: 121.4921, name: "Lantern Shop", source: "search" },
  ],
  logs: mergeTrip.logs.map((l) => (l.id === "y12" ? { ...l, placeId: "solo" } : l)),
  photos: mergeTrip.photos.map((p) => {
    if (p.id === "a2") return { ...p, contentHash: sha256("visit-a-second.jpg") };
    if (p.id === "t1") return { ...p, contentHash: sha256("visit-a-burst.jpg") };
    return p;
  }),
};

const mapOf = (page: Page) => page.getByLabel(zh.map.label, { exact: true });
const bar = (page: Page) => page.locator(".merge-bar");

/** Asks for Chinese for the rest of the visit, then writes `written` and opens it. */
async function openZh(page: Page, written: MergeTrip = trip): Promise<void> {
  await page.goto(inChinese("/"));
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
  const copies = Object.fromEntries(written.photos.map((p) => [p.id, "gps-and-zone.jpg"]));
  await storeTrip(page, written as unknown as StoredTripJson, copies);
  await expect(mapOf(page).locator(".maplibregl-canvas")).toBeVisible();
}

/** The place a log is shown in full: a phone's sheet, opened from its card, or a desktop's card. */
async function shown(page: Page, id: string): Promise<Locator> {
  const card = logById(page, id);
  await card.scrollIntoViewIfNeeded();
  if (!isPhone()) return card;
  await card.click();
  const sheet = page.locator(".sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Opens a log's edit form and gives what holds it. */
async function editZh(page: Page, id: string): Promise<Locator> {
  const where = await shown(page, id);
  await where.getByRole("button", { name: zh.card.edit, exact: true }).click();
  await expect(where.locator(".edit-form")).toBeVisible();
  return where;
}

/** Checks a part of the screen for English and overflow, and photographs it. */
async function scanAndShoot(page: Page, part: Locator, name: string, fits: Locator = part): Promise<void> {
  await expect(part).toBeVisible();
  await expectNoEnglish(page, userWords, part);
  await expectFits(fits, name);
  await shot(page, `zh-b-${name}.png`);
}

/**
 * Fails when any of `buttons` breaks its words onto a second line: Chinese breaks between any two
 * characters, so a squeezed button does that rather than overflow, which `expectFits` would see.
 */
async function expectOneLine(buttons: Locator): Promise<void> {
  const lines = await buttons.evaluateAll((els) => els.map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return { text: el.textContent, lines: new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top))).size };
  }));
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((l) => l.lines > 1)).toEqual([]);
}

const dialogNamed = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

// ---- Editing a log.

test("shows a log's edit form in Chinese, its photos' notes and Rename's nearby places included", async ({ page }) => {
  await poiFromStart(page, { otherwise: [{ name: "Yu Garden", tag: "amenity=cafe", distanceMeters: 20, providerId: "osm:N1" }] });
  await openZh(page);
  const where = await editZh(page, "y10");
  const form = where.locator(".edit-form");
  await expect(form).toContainText(zh.edit.timeFollows);
  await scanAndShoot(page, where, "edit-form");

  // Rename, with what is near the place: a kind of place in Chinese and its distance.
  await form.getByRole("button", { name: zh.form.rename, exact: true }).click();
  await expect(form).toContainText(zh.edit.renamesThere(5));
  await form.getByRole("button", { name: zh.nearby.button, exact: true }).click();
  await expect(form.locator(".todo-candidate")).toHaveText("Yu Garden · 咖啡店 · 20\u00a0公尺");
  await expect(form.getByRole("link", { name: zh.todo.openInMaps, exact: true })).toBeVisible();
  await scanAndShoot(page, form.locator(".place-rename"), "edit-rename");
  await form.getByRole("button", { name: zh.form.ok, exact: true }).click();

  // A date set by hand, a photo marked to be removed, and files chosen: one new, one already in
  // this log, one that would empty its log, and one that is no photo.
  await form.getByLabel(zh.form.time, { exact: true }).fill("10:05");
  await expect(form).toContainText(zh.edit.timeSet);
  await form.getByRole("button", { name: zh.edit.removePhoto(1), exact: true }).click();
  await expect(form).toContainText(zh.edit.removeSome(1));
  await expectOneLine(form.locator(".undo-remove"));
  await form.locator('input[type="file"]').setInputFiles([
    { name: "gps-and-zone.jpg", mimeType: "image/jpeg", buffer: fixtureBytes("gps-and-zone.jpg") },
    { name: "visit-a-second.jpg", mimeType: "image/jpeg", buffer: fixtureBytes("visit-a-second.jpg") },
    { name: "visit-a-burst.jpg", mimeType: "image/jpeg", buffer: fixtureBytes("visit-a-burst.jpg") },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no photo") },
  ]);
  await expect(form.locator(".added-notes li")).toHaveCount(4);
  await expect(form.locator(".added-notes")).toContainText(zh.addedPhoto.here("visit-a-second.jpg"));
  await expect(form.locator(".added-notes")).toContainText(zh.edit.cannotAdd("notes.txt", zh.edit.notAPhoto));
  await scanAndShoot(page, where, "edit-notes");
});

test("shows the discard question, Move to and Choose a place in Chinese", async ({ page }) => {
  await openZh(page);
  const where = await editZh(page, "y10");
  const form = where.locator(".edit-form");
  await form.getByLabel(zh.edit.description, { exact: true }).fill("Morning walk");
  await page.goBack();
  const discard = dialogNamed(page, zh.edit.discardTitle);
  await scanAndShoot(page, discard, "edit-discard");
  await discard.getByRole("button", { name: zh.edit.keepEditing, exact: true }).click();

  await form.getByRole("button", { name: zh.edit.selectPhoto(1, "10:00"), exact: true }).click();
  await form.getByRole("button", { name: zh.edit.moveCount(1), exact: true }).click();
  const move = dialogNamed(page, zh.placeDialogs.movePhotosTo(1));
  await scanAndShoot(page, move, "move-photos", move.locator(".choices"));
  await move.getByRole("button", { name: zh.placeDialogs.newLogElsewhere, exact: true }).click();
  const chooser = dialogNamed(page, zh.placeDialogs.choose);
  await scanAndShoot(page, chooser, "choose-place", chooser.locator(".choices"));

  await answerSearches(page, [kiyomizu]);
  await chooser.getByLabel(zh.search.label, { exact: true }).fill("Yu Garden");
  await expect(chooser.getByRole("option")).toHaveCount(1);
  await scanAndShoot(page, chooser, "choose-place-results", chooser.locator(".choices"));
  await answerSearches(page, []);
  await chooser.getByLabel(zh.search.label, { exact: true }).fill("Teahouse");
  await expect(chooser).toContainText(zh.search.nothing);
  await scanAndShoot(page, chooser, "choose-place-nothing", chooser.locator(".add-place-note"));

  // Picking a point for the new log: the bar, then what was tapped.
  await chooser.getByRole("button", { name: zh.placeDialogs.pickPoint, exact: true }).click();
  const pick = page.locator(".pick-bar");
  await expect(pick).toContainText(zh.pick.prompt);
  await scanAndShoot(page, pick, "pick-bar");
  const box = await mapOf(page).locator(".maplibregl-canvas").boundingBox();
  if (!box) throw new Error("no map");
  const at = { x: box.x + box.width * 0.15, y: box.y + box.height * 0.45 };
  if (isPhone()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(pick.getByRole("button", { name: zh.pick.usePoint, exact: true })).toBeVisible();
  await scanAndShoot(page, pick, "pick-bar-chosen");
});

test("asks to delete a log in Chinese and says so after", async ({ page }) => {
  await openZh(page);
  const where = await editZh(page, "y11");
  await where.getByRole("button", { name: zh.edit.deleteLog, exact: true }).click();
  const confirm = dialogNamed(page, zh.deleteLogs.questionWithPhotos(1, 2));
  await expect(confirm).toContainText(zh.deleteLogs.photosGo);
  await scanAndShoot(page, confirm, "delete-log");
  await confirm.getByRole("button", { name: zh.form.delete, exact: true }).click();
  await scanAndShoot(page, page.getByText(zh.deleteLogs.deleted(1), { exact: true }), "deleted-note");
});

// ---- "Add a place".

test("shows Add a place in Chinese: its search, warnings, both confirm steps and picking", async ({ page }) => {
  await openZh(page);
  await page.getByRole("button", { name: zh.add.label, exact: true }).click();
  await page.getByRole("button", { name: zh.add.addPlace, exact: true }).click();
  const panel = dialogNamed(page, zh.add.addPlace);
  const field = panel.getByLabel(zh.search.label, { exact: true });
  await scanAndShoot(page, panel, "add-place");

  await field.fill("https://maps.app.goo.gl/abc");
  await expect(panel.getByRole("alert")).toBeVisible();
  // The link in the field is what was pasted.
  await expectNoEnglish(page, { allow: [/https:\S+/g] }, panel);
  await expectFits(panel, "the short link's warning");
  await shot(page, "zh-b-add-place-short-link.png");
  await field.fill("https://example.com/somewhere");
  await expect(panel.getByRole("alert")).toContainText("高德地圖");
  await expectNoEnglish(page, { allow: [...userWords.allow, "Google", /https:\S+/g] }, panel.getByRole("alert"));
  await field.fill("95, 200");
  await expect(panel.getByRole("alert")).toHaveText(zh.search.notCoordinates);
  await expectNoEnglish(page, userWords, panel.getByRole("alert"));

  await answerSearches(page, [kiyomizu]);
  await field.fill("Teahouse");
  await expect(panel.getByRole("option")).toHaveCount(1);
  await scanAndShoot(page, panel, "add-place-results");

  await panel.getByRole("button", { name: zh.newPlace.pickOnMap, exact: true }).click();
  await expect(panel).toContainText(zh.newPlace.tapWhere);
  await scanAndShoot(page, panel, "add-place-picking");
  await panel.locator(".add-place-picking button").click();

  // A result's confirm step, on a date after the trip's last day.
  await panel.getByRole("option").click();
  await panel.getByLabel(zh.form.date, { exact: true }).fill("2026-10-05");
  await expect(panel).toContainText(zh.newPlace.daysAfter(3));
  await expect(panel.getByRole("button", { name: zh.newPlace.addAnyway, exact: true })).toBeVisible();
  await scanAndShoot(page, panel, "add-place-confirm");
  await panel.getByRole("button", { name: zh.form.back, exact: true }).click();

  // Nothing found, so the name can be written down without a point.
  await answerSearches(page, []);
  await field.fill("Dumpling shop");
  await panel.getByRole("button", { name: zh.newPlace.withoutPoint, exact: true }).click();
  await panel.getByLabel(zh.form.date, { exact: true }).fill("2026-09-29");
  await expect(panel).toContainText(zh.newPlace.daysBefore(2));
  await scanAndShoot(page, panel, "add-without-point");
});

test("shows the map's menu and a picked point's confirm step in Chinese", async ({ page }) => {
  await openZh(page);
  await answerWhatIsAt(page, arashiyamaUdon);
  const box = await mapOf(page).locator(".maplibregl-canvas").boundingBox();
  if (!box) throw new Error("no map");
  const at = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.5 };
  if (isPhone()) await longPressAt(page, at);
  else await rightClickAt(page, at);
  const menu = page.locator(".map-menu");
  await scanAndShoot(page, menu, "map-menu");
  await menu.getByRole("button", { name: zh.pinCard.addHere, exact: true }).click();

  const panel = dialogNamed(page, zh.add.addPlace);
  await expect(panel).toContainText(zh.newPlace.useName);
  await expect(panel).toContainText(zh.newPlace.unnamedPlace);
  await expect(mapOf(page).getByRole("img", { name: zh.newPlace.beingAdded, exact: true })).toBeVisible();
  await expectNoEnglish(page, { allow: [...userWords.allow, arashiyamaUdon.line] }, panel);
  await expectFits(panel, "picked point");
  await shot(page, "zh-b-add-picked.png");
});

// ---- The assistant sheets, opened from the to-do list, which another part translates.

async function openSheet(page: Page, which: "first" | "last"): Promise<Locator> {
  await page.locator(".todo-button").click();
  await page.locator("button.find-points")[which]().click();
  const sheet = page.locator(".find-points-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/** What the copied list keeps in every language: the answer's format, the ids and the places' names. */
const listTokens = [/"(id|name|lat|lng|kind|found|source|sure)"/g, /\b(id|true|false|null|JSON)\b/g];

/** The list to copy is in Chinese (spec/platform.md, "The interface language"). */
async function checkCopiedList(sheet: Locator): Promise<void> {
  const text = await sheet.locator("textarea.find-box").inputValue();
  // A data line starts with its id, which is taken out; the names on it are the user's.
  const prose = [...listTokens, ...userWords.allow].reduce<string>(
    (rest, token) => rest.replaceAll(token, " "),
    text.replace(/^[^\s{]+ \|/gm, ""),
  );
  expect(prose.match(/[A-Za-z]+/g), "English words in the list to copy").toBeNull();
}

async function checkSheet(page: Page, sheet: Locator, name: string): Promise<void> {
  // The boxes hold the list to copy, checked by checkCopiedList, and what the test pasted; their
  // labels are checked outside them.
  await expectNoEnglish(page, { allow: [...userWords.allow, "Claude", "ChatGPT", "Gemini", "Anthropic", "OpenAI", "Google", "example.com"], skip: ["textarea.find-box"] }, sheet);
  await expectFits(sheet.locator(".summary-actions, h2"), name);
  await expectOneLine(sheet.locator(".summary-actions button"));
  await shot(page, `zh-b-${name}.png`);
}

test("shows Find points with an assistant in Chinese, from its list to Done", async ({ page }) => {
  await openZh(page);
  const sheet = await openSheet(page, "first");
  await expect(sheet.getByRole("heading")).toHaveText(zh.assistant.findTitle);
  await checkCopiedList(sheet);
  await checkSheet(page, sheet, "find-list");

  await sheet.getByRole("button", { name: zh.assistant.haveAnswer, exact: true }).click();
  const answer = sheet.getByLabel(zh.assistant.answerLabel, { exact: true });
  await answer.fill("nothing here");
  await expect(sheet).toContainText(zh.assistant.noPointList);
  await checkSheet(page, sheet, "find-no-list");
  await answer.fill('[{"id":"find","name":"Dumpling shop","lat":31.235,"lng":121.488,"found":true,"source":"example.com","sure":true},{"id":"other","name":"Teahouse"}]');
  await expect(sheet).toContainText(zh.assistant.pointsFound(1));
  await expect(sheet).toContainText(zh.assistant.unmatchedFind(1));
  await checkSheet(page, sheet, "find-answer");

  await sheet.getByRole("button", { name: zh.assistant.checkPoints(1), exact: true }).click();
  await expect(sheet).toContainText(zh.assistant.position(1, 1));
  await expect(sheet).toContainText(zh.assistant.sure);
  await checkSheet(page, sheet, "find-check");
  await sheet.getByRole("button", { name: zh.assistant.accept, exact: true }).click();
  await expect(sheet).toContainText(zh.assistant.added(1, 0));
  await checkSheet(page, sheet, "find-done");
});

test("shows looking up names and Name places with an assistant in Chinese", async ({ page }) => {
  await poiFromStart(page, { fail: { name: "BusyError", message: "Overpass is busy" } });
  await page.goto(inChinese("/"));
  await storeTrip(page, tripOf("shanghai-lookups", "Shanghai lookups", [{ place: lane, hhmm: "09:00" }]), {});
  await page.locator(".todo-button").click();
  const line = page.locator(".lookup-line");
  await expect(line).toContainText(zh.lookup.busy);
  await expect(line.getByRole("button", { name: zh.lookup.lookAgainNow, exact: true })).toBeVisible();
  await scanAndShoot(page, line, "lookup-line");

  await page.locator("button.find-points").click();
  const sheet = page.locator(".find-points-sheet");
  await expect(sheet.getByRole("heading")).toHaveText(zh.assistant.nameTitle);
  await checkCopiedList(sheet);
  await checkSheet(page, sheet, "name-list");
  await sheet.getByRole("button", { name: zh.assistant.haveAnswer, exact: true }).click();
  await sheet.getByLabel(zh.assistant.answerLabel, { exact: true }).fill('[{"id":"lane","name":"Teahouse","source":"example.com","sure":false}]');
  await checkSheet(page, sheet, "name-answer");
  await sheet.getByRole("button", { name: zh.assistant.checkNames(1), exact: true }).click();
  await expect(sheet).toContainText(zh.assistant.unsure);
  await checkSheet(page, sheet, "name-check");
});

// ---- Choosing, merging and deleting.

async function startChoosing(page: Page): Promise<void> {
  await page.getByRole("button", { name: zh.trip.menu, exact: true }).click();
  await page.getByRole("button", { name: zh.trip.selectLogs, exact: true }).click();
  await expect(bar(page)).toBeVisible();
}

const tick = (page: Page, id: string) => logById(page, id).getByRole("checkbox").click();

test("shows the choosing bar's lines, the merge confirmation and the delete question in Chinese", async ({ page }) => {
  await openZh(page);
  await startChoosing(page);
  await expect(bar(page)).toContainText(zh.choosing.tooFew);
  await scanAndShoot(page, bar(page), "choosing-none");

  await tick(page, "note");
  await tick(page, "find");
  await expect(bar(page)).toContainText(zh.choosing.andCannot(zh.choosing.noPhotos(zh.choosing.logAt("The Bund", "08:00")), 1));
  await scanAndShoot(page, bar(page), "choosing-cannot");
  await bar(page).getByRole("button", { name: zh.choosing.clear, exact: true }).click();

  await tick(page, "y10");
  await tick(page, "y12");
  await expect(bar(page)).toContainText("夾在中間");
  await scanAndShoot(page, bar(page), "choosing-between");
  // While choosing, a card's marks start beside its checkbox and still end inside the card.
  if (isPhone()) {
    const card = await logById(page, "y11").boundingBox();
    const mark = await logById(page, "y11").locator(".mark-estimated").boundingBox();
    if (!card || !mark) throw new Error("the estimated card and its mark");
    expect(mark.x + mark.width).toBeLessThanOrEqual(card.x + card.width);
  }
  await bar(page).getByRole("button", { name: zh.choosing.clear, exact: true }).click();

  // Two places, one of them unnamed and far off, and two times.
  await tick(page, "y12");
  await tick(page, "tea");
  await bar(page).getByRole("button", { name: zh.choosing.merge(2), exact: true }).click();
  const confirm = dialogNamed(page, zh.mergeConfirm.title(2));
  await expect(confirm).toContainText(zh.mergeConfirm.keepPlace);
  await expect(confirm).toContainText(zh.mergeConfirm.keepTime);
  await confirm.getByRole("radio").nth(1).check();
  await expect(confirm).toContainText(zh.mergeConfirm.nameGoes("Lantern Shop"));
  await expect(confirm).toContainText(/這些地點相距 \d\.\d 公里/);
  await expectNoEnglish(page, { allow: [...userWords.allow] }, confirm);
  await expectFits(confirm, "merge-confirm");
  await shot(page, "zh-b-merge-confirm.png");
  await confirm.getByRole("button", { name: zh.form.cancel, exact: true }).click();

  await bar(page).getByRole("button", { name: zh.form.delete, exact: true }).click();
  const remove = dialogNamed(page, zh.deleteLogs.questionWithPhotos(2, 2));
  await scanAndShoot(page, remove, "delete-logs");
});

test("says in Chinese why Group waits", async ({ page }) => {
  await openZh(page, { ...trip, groups: [{ id: "grp", name: "Old Town", logs: ["y10", "y11"] }] } as MergeTrip);
  await startChoosing(page);
  await page.locator("[data-group-id] .group-chevron").click();
  await tick(page, "y11");
  await tick(page, "y12");
  await expect(bar(page)).toContainText(zh.groups.alreadyIn("Yu Garden", "11:00", "Old Town"));
  await scanAndShoot(page, bar(page), "choosing-grouped");
  await tick(page, "y12");
  await expect(bar(page).getByRole("button", { name: zh.groups.removeFromGroup, exact: true })).toBeVisible();
  await scanAndShoot(page, bar(page), "choosing-remove-from-group");
});

test("draws around places with the hint and the count in Chinese", async ({ page }) => {
  await openZh(page);
  await startChoosing(page);
  const draw = mapOf(page).getByRole("button", { name: zh.choosing.draw, exact: true });
  await draw.click();
  const hint = page.locator(isPhone() ? ".merge-bar" : ".lasso-float");
  await expect(hint).toContainText(zh.choosing.drawHint);
  await scanAndShoot(page, hint, "draw-hint");

  const box = await page.locator(".lasso-surface").boundingBox();
  if (!box) throw new Error("no drawing surface");
  await stroke(page, circleAt({ x: box.x + 60, y: box.y + box.height * 0.6 }, 30));
  await expect(hint).toContainText(zh.choosing.nothingInside(1));
  await scanAndShoot(page, hint, "draw-nothing");

  // Around everything in view, whose pins the map keeps clear of its edges.
  const [left, right, top, bottom] = [box.x + 4, box.x + box.width - 4, box.y + 4, box.y + box.height - 4];
  await stroke(page, [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }]);
  await expect(bar(page).locator(".merge-line")).toContainText("筆紀錄");
  await scanAndShoot(page, bar(page), "draw-caught");
});

// ---- Pin cards.

test("shows pin cards and the rename dialog in Chinese", async ({ page }) => {
  await openZh(page);
  await mapOf(page).getByRole("button", { name: new RegExp(`^${yuName}，`) }).click();
  const card = page.locator(".pin-card");
  await expect(card).toContainText("第 1 天 · 10月1日 週四 · 10:00");
  await scanAndShoot(page, card, "pin-card-visits");
  await card.getByRole("button", { name: zh.form.rename, exact: true }).click();
  const rename = dialogNamed(page, zh.placeDialogs.renameTitle);
  await expect(rename).toContainText(zh.placeDialogs.renamesIn(5));
  await scanAndShoot(page, rename, "rename-place");
  await rename.getByRole("button", { name: zh.form.cancel, exact: true }).click();

  // The unnamed teahouse: one visit, with the link to a map app.
  await mapOf(page).getByRole("button", { name: "31.227, 121.470", exact: true }).click();
  await expect(card.getByRole("link", { name: zh.todo.openInMaps, exact: true })).toBeVisible();
  await scanAndShoot(page, card, "pin-card");
});
