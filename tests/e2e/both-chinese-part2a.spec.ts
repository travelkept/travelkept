import { expect, test, type Locator, type Page } from "@playwright/test";
import { zhHant as zh } from "../../src/ui/words/zh-hant";
import { holdWrites, installWriteGate, releaseWrites } from "./add-place-helpers";
import { logById } from "./card-helpers";
import { camera, clockTrip, phoneFiles, sonyFiles } from "./camera-clock-shared";
import { editTrip, openEditTrip } from "./edit-helpers";
import { beijingTrip, forbiddenCity, openGroupTrip, palaceGroup, titles } from "./group-helpers";
import { addControl, allowDecodes, createTrip, emptyImport, fixturePaths, holdDecodes, installDecodeGate, releaseDecodes, tripName } from "./import-helpers";
import { expectFits, expectNoEnglish, inChinese } from "./language-helpers";
import { gpxFile } from "./location-history-shared";
import { isPhone } from "./map-helpers";
import { shot } from "./pick-helpers";
import { busyFailure, poiFromStart } from "./poi-helpers";
import { shanghaiTrip, openShanghai } from "./todo-in-edit-shared";

// The interface in Traditional Chinese, part 2 (spec/platform.md, "The interface language"): the
// summary and progress of an import and of a location history import, the to-do list and a log's
// "To do" box, and groups of logs. Each screen is scanned for words left in English and for words
// that do not fit. The screens are reached in Chinese from the start, so trips are opened by the
// usual helpers and then loaded again with Chinese asked for.
//
// Left out of the scans: error notices, which stay English until they are error kinds, and the
// parts of the edit form and of choosing logs that belong to other screens' Chinese.
test.use({ timezoneId: "Asia/Taipei" });

/** The words of the summary's errors and their buttons. */
const errors = [".not-imported > p:first-child", ".not-imported > div > p", ".error-actions", ".error-details"];

/** Loads the open page again in Chinese; the choice by address lasts for the tab. */
async function inChineseNow(page: Page, path: string): Promise<void> {
  await page.goto(inChinese(path));
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
}

const todoButton = (page: Page) => page.locator(".todo-button");
const list = (page: Page) => page.locator("section.todo");
const dialogNamed = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name, exact: typeof name === "string" });

async function openTodoZh(page: Page): Promise<void> {
  await todoButton(page).click();
  await expect(list(page).getByRole("heading", { name: zh.todo.title, exact: true })).toBeVisible();
}

/** Every row and control of the list that is tight on a phone. */
async function expectListFits(page: Page): Promise<void> {
  await expectFits(list(page).locator(".todo-title, h3, .gap-box, .group-button, .find-points, .lookup-line, li.todo-row"), "the to-do list");
}

const importSummary = (page: Page) => dialogNamed(page, /^已匯入 \d+ 張照片$/);

/** Chooses `files` to import from the empty panel or the add menu, by their Chinese names. */
async function chooseImportZh(page: Page, files: string[]): Promise<void> {
  const empty = page.getByRole("button", { name: zh.add.importPhotos, exact: true });
  await expect(page.getByRole("button", { name: zh.add.label }).or(empty).filter({ visible: true }).first()).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  if (await empty.isVisible()) await empty.click();
  else {
    await page.getByRole("button", { name: zh.add.label }).click();
    await page.getByText(zh.add.importPhotos, { exact: true }).click();
  }
  await (await chooser).setFiles(files);
}

test("shows an import's progress, summary and what it left to do in Chinese", async ({ page }) => {
  await installWriteGate(page);
  await installDecodeGate(page);
  await createTrip(page);
  // The address the new trip is open at, so it is the trip that is loaded again.
  const { pathname, search } = new URL(page.url());
  await inChineseNow(page, `${pathname}${search}`);
  await expect(page.getByRole("heading", { name: tripName, exact: true })).toBeVisible();
  await expect(emptyImport(page).or(addControl(page))).toHaveCount(0);
  const files = fixturePaths();
  await holdDecodes(page);
  await chooseImportZh(page, files);

  const progress = page.locator(".import-progress");
  await expect(progress.getByRole("heading", { name: zh.importSummary.stageReading, exact: true })).toBeVisible();
  await allowDecodes(page, 2);
  await expect(progress.locator(".import-count")).toContainText(`/ ${String(files.length)}`);
  await expectNoEnglish(page, {}, progress);
  await expectFits(progress, "the progress");
  await shot(page, "zh-import-progress.png");
  await holdWrites(page);
  await releaseDecodes(page);
  await expect(progress.getByRole("heading", { name: zh.importSummary.stagePlacing, exact: true })).toBeVisible();
  await expectNoEnglish(page, {}, progress);
  await releaseWrites(page);

  const summary = importSummary(page);
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await expect(summary).toContainText(zh.importSummary.notImported);
  await expect(summary.getByRole("button", { name: /^開啟待辦清單（\d+）$/ })).toBeVisible();
  // The files' names and formats are the user's own, and Android is another company's name.
  await expectNoEnglish(page, { allow: [/[\w-]+\.(jpg|jpeg|png|txt|heic|mp4|gif|tiff)/gi, /\b(HEIC|TIFF)\b/g, "Android"], skip: errors }, summary);
  await expectFits(summary.locator(".summary-row, .summary-actions, .summary-history, h2, .summary-aside"), "the summary");
  await shot(page, "zh-import-summary.png");

  await summary.getByRole("button", { name: /^開啟待辦清單/ }).click();
  await expect(list(page)).toBeVisible();
  await expectNoEnglish(page, { allow: [tripName, "Google"] }, list(page));
  await expectListFits(page);
  await shot(page, "zh-todo-after-import.png");
});

test("shows a location history import's result in Chinese", async ({ page }) => {
  await openEditTrip(page);
  await inChineseNow(page, `/?trip=${editTrip.trip.id}`);
  await page.getByRole("button", { name: zh.trip.menu, exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByText(zh.trip.importHistory, { exact: true }).click();
  const file = gpxFile();
  await (await chooser).setFiles({ name: file.name, mimeType: "application/gpx+xml", buffer: Buffer.from(file.text) });

  const result = dialogNamed(page, zh.importSummary.historyTitle);
  await expect(result).toBeVisible();
  await expect(result.getByRole("button", { name: zh.importSummary.forget, exact: true })).toBeVisible();
  await expectNoEnglish(page, { skip: errors }, result);
  await expectFits(result.locator(".summary-row, .summary-actions, .summary-history, h2, .summary-note"), "the history result");
  await shot(page, "zh-history-result.png");
  await result.getByRole("button", { name: zh.importSummary.forget, exact: true }).click();
  await expect(result).toContainText(zh.importSummary.forgotten);
  await expectNoEnglish(page, { skip: errors }, result);
});

test("shows the to-do list's rows without a place, with a file's time and estimated in Chinese", async ({ page }) => {
  await openEditTrip(page);
  await inChineseNow(page, `/?trip=${editTrip.trip.id}`);
  await openTodoZh(page);
  await expect(list(page).getByRole("button", { name: zh.todo.giveItAPlace, exact: true })).toHaveCount(2);
  await expect(list(page)).toContainText("第 1 天 · 10月1日 週四");
  const names = { allow: [editTrip.trip.name, ...editTrip.places.flatMap((p) => p.name ?? [])] };
  await expectNoEnglish(page, names);
  await expectListFits(page);
  await shot(page, "zh-todo.png");

  await list(page).getByRole("radio", { name: zh.todo.gapOff, exact: true }).click();
  await expect(list(page)).toContainText(zh.todo.gapHintOff);
  await expectNoEnglish(page, names);

  await list(page).getByRole("button", { name: zh.todo.showPhoto, exact: true }).first().click();
  const viewer = page.locator(".viewer");
  await expect(viewer).toBeVisible();
  if (!isPhone()) await expect(viewer).toContainText("第 1 天");
  await expectNoEnglish(page, names, viewer);
});

// The candidates are the fake lookup's, in their own words.
const shanghaiNames = { allow: ["Shanghai walk", "Jing'an Corner Café", "Changle Road Station", "Night Market", "The Bund", "Noodles", "Tea"] };

test("shows places to name, their candidates and the lookup's line in Chinese", async ({ page }) => {
  await poiFromStart(page, { fail: busyFailure });
  await openShanghai(page);
  await inChineseNow(page, `/?trip=${shanghaiTrip().trip.id}`);
  await openTodoZh(page);
  await expect(list(page)).toContainText(zh.lookup.several);
  await expect(list(page)).toContainText(zh.lookup.oneFar);
  await expectNoEnglish(page, shanghaiNames);
  await expectListFits(page);
  await shot(page, "zh-todo-name-places.png");

  await list(page).getByRole("button", { name: zh.todo.lookUpAgain, exact: true }).click();
  await expect(list(page).locator(".lookup-line")).toContainText(zh.lookup.busy);
  await expect(list(page).locator(".lookup-line").getByRole("button", { name: zh.lookup.lookAgainNow, exact: true })).toBeVisible();
  await expectNoEnglish(page, shanghaiNames);
  await expectListFits(page);
  await shot(page, "zh-todo-lookup-busy.png");

  await list(page).getByRole("button", { name: zh.todo.noNameNeeded, exact: true }).first().click();
  const note = page.getByRole("status").filter({ hasText: zh.todo.removed });
  await expect(note.getByRole("button", { name: zh.todo.undo, exact: true })).toBeVisible();
  await expectNoEnglish(page, {}, note);
  await expectFits(note, "the undo note");
});

test("shows a log's \"To do\" box in Chinese", async ({ page }) => {
  await openShanghai(page);
  await inChineseNow(page, `/?trip=${shanghaiTrip().trip.id}`);
  const card = logById(page, "corner-1");
  if (isPhone()) await card.click();
  await (isPhone() ? page.locator(".sheet") : card).getByRole("button", { name: zh.card.edit, exact: true }).click();
  const box = page.locator(".todo-box");
  await expect(box).toContainText(zh.lookup.several);
  await box.scrollIntoViewIfNeeded();
  await expectNoEnglish(page, shanghaiNames, box);
  await expectFits(box, "the to-do box");
  await shot(page, "zh-todo-box.png");

  await box.getByRole("button", { name: zh.todo.noNameNeeded, exact: true }).click();
  await expect(box.getByRole("button", { name: zh.todo.undo, exact: true })).toBeVisible();
  await expectNoEnglish(page, shanghaiNames, box);
  await expectFits(box, "the to-do box, marked");
});

test("says in Chinese what Save will do with an added photo", async ({ page }) => {
  await openEditTrip(page);
  await inChineseNow(page, `/?trip=${editTrip.trip.id}`);
  const card = logById(page, "note");
  if (isPhone()) await card.click();
  const where = isPhone() ? page.locator(".sheet") : card;
  await where.getByRole("button", { name: zh.card.edit, exact: true }).click();
  await where.locator('input[type="file"]').setInputFiles(fixturePaths(["gps-and-zone.jpg"]));
  const line = where.locator("li.field-note");
  await expect(line).toContainText("將加入");
  await expectNoEnglish(page, { allow: ["gps-and-zone.jpg", "Temple"] }, line);
  await expectFits(line, "the added photo's line");
});

test("shows a camera whose clock may be wrong in Chinese", async ({ page }) => {
  await openEditTrip(page, clockTrip);
  await inChineseNow(page, `/?trip=${clockTrip.trip.id}`);
  await chooseImportZh(page, fixturePaths([...phoneFiles, ...sonyFiles]));
  const summary = importSummary(page);
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await summary.getByRole("button", { name: zh.importSummary.close, exact: true }).click();
  await openTodoZh(page);
  const row = list(page).locator("li.todo-row").filter({ hasText: camera });
  await expect(row.getByRole("button", { name: zh.todo.clockIsRight, exact: true })).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await expectNoEnglish(page, { allow: [camera, ...clockTrip.places.flatMap((p) => p.name ?? [])] }, row);
  await expectFits(row, "the camera's row");
  await shot(page, "zh-todo-camera.png");
});

// ---- Groups (timeline.md, "Groups")

const beijing = beijingTrip();
const beijingNames = { allow: [beijing.trip.name, palaceGroup.name, ...Object.values(titles), "Meridian Gate", "Jasmine tea by the moat", "Temple of Heaven"] };
const groupCard = (page: Page) => page.locator("[data-group-id]");

async function openBeijingZh(page: Page, groups = [palaceGroup]): Promise<void> {
  await openGroupTrip(page, beijingTrip(groups));
  await inChineseNow(page, `/?trip=${beijing.trip.id}`);
  await expect(page.getByLabel(zh.map.label, { exact: true }).locator(".maplibregl-canvas")).toBeVisible();
}

test("shows a group's card, the open group and its photo viewer in Chinese", async ({ page }) => {
  await openBeijingZh(page);
  const card = groupCard(page);
  await expect(card).toContainText("6 個停留點 · 9 張照片");
  await expectNoEnglish(page, beijingNames);
  await expectFits(card, "the group's card");
  await shot(page, "zh-group-card.png");

  let open: Locator = card;
  if (isPhone()) {
    await card.getByText(palaceGroup.name).first().click();
    open = page.locator(".sheet");
    await expect(open.getByRole("button", { name: zh.groups.close, exact: true })).toBeVisible();
    await expectNoEnglish(page, beijingNames, open);
    await expectFits(open.locator(".sheet-head, .cover"), "the open group");
    await shot(page, "zh-group-sheet.png");
  }
  await open.locator(".large-photo").click();
  const viewer = page.locator(".viewer");
  await expect(viewer).toBeVisible();
  if (!isPhone()) await expect(viewer.locator(".viewer-head")).toContainText("第 1 天 · 12月5日 週六");
  await expectNoEnglish(page, beijingNames, viewer);
  await expectFits(viewer.locator(".viewer-head"), "the viewer's head");
  await shot(page, "zh-group-viewer.png");
});

test("shows a group's menu, renaming, its stops and ungrouping in Chinese", async ({ page }) => {
  await poiFromStart(page, { otherwise: [forbiddenCity] });
  await openBeijingZh(page);
  const card = groupCard(page);
  await card.getByRole("button", { name: zh.groups.showStops(6), exact: true }).click();
  await expect(card.getByRole("button", { name: zh.groups.hideStops, exact: true })).toBeVisible();
  await expectNoEnglish(page, beijingNames);

  await card.getByRole("button", { name: zh.groups.more(palaceGroup.name), exact: true }).click();
  await expectNoEnglish(page, beijingNames);
  await shot(page, "zh-group-menu.png");
  await page.getByText(zh.groups.rename, { exact: true }).click();
  const dialog = dialogNamed(page, zh.groups.renameTitle);
  await expect(dialog.getByRole("button", { name: forbiddenCity.name, exact: true }).first()).toBeVisible();
  await expectNoEnglish(page, beijingNames, dialog);
  await expectFits(dialog, "the rename dialog");
  await shot(page, "zh-group-rename.png");
  await dialog.getByRole("button", { name: zh.groups.cancel, exact: true }).click();

  await card.getByRole("button", { name: zh.groups.more(palaceGroup.name), exact: true }).click();
  await page.getByText(zh.groups.ungroup, { exact: true }).click();
  const note = page.getByRole("status").filter({ hasText: zh.groups.ungrouped(palaceGroup.name) });
  await expect(note.getByRole("button", { name: zh.groups.undo, exact: true })).toBeVisible();
  await expectNoEnglish(page, beijingNames, note);
  await expectFits(note, "the ungrouped note");
});

test("shows making a group from chosen logs, and taking a stop out, in Chinese", async ({ page }) => {
  await openBeijingZh(page, []);
  await page.getByRole("button", { name: zh.trip.menu, exact: true }).click();
  await page.getByText(zh.trip.selectLogs, { exact: true }).click();
  const tick = (id: string) => logById(page, id).locator("input.merge-check").click();
  await tick("a");
  await tick("c");
  const group = page.getByRole("button", { name: zh.groups.group, exact: true });
  await expectFits(group, "the Group button");
  await group.click();
  const dialog = dialogNamed(page, zh.groups.title(3));
  await expect(dialog).toContainText(zh.groups.alsoTakesIn(1));
  await expectNoEnglish(page, beijingNames, dialog);
  await expectFits(dialog, "the group dialog");
  await shot(page, "zh-group-new.png");
});

test("says in Chinese why Group waits, and that a stop was removed from its group", async ({ page }) => {
  await openBeijingZh(page);
  await page.getByRole("button", { name: zh.trip.menu, exact: true }).click();
  await page.getByText(zh.trip.selectLogs, { exact: true }).click();
  await groupCard(page).getByRole("button", { name: zh.groups.showStops(6), exact: true }).click();
  const tick = (id: string) => logById(page, id).locator("input.merge-check").click();
  await tick("d");
  const remove = page.getByRole("button", { name: zh.groups.removeFromGroup, exact: true });
  await expectFits(remove, "the Remove from group button");
  await tick("jingshan");
  const why = page.locator(".merge-reason").filter({ hasText: "已在" });
  await expect(why).toBeVisible();
  await expectNoEnglish(page, beijingNames, why);
  await tick("jingshan");
  await remove.click();
  const note = page.getByRole("status").filter({ hasText: zh.groups.removedStops(1, palaceGroup.name) });
  await expect(note).toBeVisible();
  await expectNoEnglish(page, beijingNames, note);
  await shot(page, "zh-group-removed.png");
});

test("shows the to-do list's row of a group's unnamed stops in Chinese", async ({ page }) => {
  await openBeijingZh(page);
  await openTodoZh(page);
  const row = list(page).locator("li.todo-row").filter({ hasText: zh.todo.unnamedStops(palaceGroup.name, 3) });
  await expect(row.getByRole("button", { name: zh.todo.nameThem, exact: true })).toBeVisible();
  await expectNoEnglish(page, beijingNames);
  await expectListFits(page);
  await shot(page, "zh-todo-group.png");
});
