import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8 } from "fflate";
import { zhHant as zh } from "../../src/ui/words/zh-hant";
import { runInApp } from "./android-helpers";
import { camera, clockTrip, importClockFixtures, phoneFiles, sonyFiles } from "./camera-clock-shared";
import { openEditTrip } from "./edit-helpers";
import { writeZip } from "./export-shared";
import { createTrip, fixtureBytes, fixturePaths, importFiles } from "./import-helpers";
import { keptTrip } from "./kept-history-shared";
import { expectFits, expectNoEnglish, inChinese } from "./language-helpers";
import { goOffline, isPhone } from "./map-helpers";
import { shot } from "./pick-helpers";
import { deletedFile, hoursAgo, keptFile, now } from "./recently-deleted-shared";
import { cityFromStart, openTaiwan, shareModel, shareShot, taiwanTrip } from "./share-helpers";
import { answerNext, guardGoogle } from "./sign-in-shared";
import { attachDrive, holdAtUpload, manyPhotos, sharedDrive, signInAndUpload } from "./sync-shared";
import { kyoto, kyotoJson, kyotoPhotos, lisbon, seed } from "./trip-list-shared";

// The screens left over from the other Chinese specs (spec/platform.md, "The interface language";
// spec/features/sharing.md for the shared image): trip dialogs, Recently deleted, camera clocks,
// the kept location history, the account and sync, the update notice, a browser that cannot keep
// trips, and sharing. On each: no English of the app's own, words that fit, and a screenshot.
// Error messages are not asked for here: they become Chinese with their error kinds.
//
// Steps that use the English helpers set the trip up first, then ask for Chinese with "?lang=zh-TW".
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });

async function expectChinese(page: Page, where: Locator, allow: (string | RegExp)[] = [], name?: string): Promise<void> {
  await expectNoEnglish(page, { allow }, where);
  await expectFits(where, name ?? "the dialog");
}

/** Reloads the page in Chinese, keeping the trip it names. */
async function switchToChinese(page: Page): Promise<void> {
  await page.goto(inChinese(new URL(page.url()).pathname + new URL(page.url()).search));
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
}

async function askForChinese(page: Page): Promise<void> {
  await page.goto(inChinese("/"));
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hant-TW");
}

async function openTripMenu(page: Page): Promise<void> {
  await page.getByRole("button", { name: zh.trip.menu, exact: true }).click();
}

const menuItem = (page: Page, name: string) => page.locator(".trip-menu-items").getByRole("button", { name, exact: true });

const tripNames = ["Kyoto weekend", "Lisbon"];

test("renames and deletes a trip in Chinese", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto });
  await page.goto("/?trip=kyoto");
  await openTripMenu(page);
  await menuItem(page, zh.trip.rename).click();
  const rename = dialog(page, zh.trip.rename);
  await expectChinese(page, rename, tripNames);
  await shot(page, "zh-c-rename.png");
  await rename.getByRole("button", { name: zh.form.cancel }).click();

  await openTripMenu(page);
  await menuItem(page, zh.trip.delete).click();
  const remove = dialog(page, zh.tripDialogs.deleteNamed("Kyoto weekend"));
  await expect(remove).toContainText(zh.tripDialogs.binnedHere);
  await expectChinese(page, remove, tripNames);
  await shot(page, "zh-c-delete-trip.png");
});

test("asks about importing a trip already on the device in Chinese", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto });
  await page.goto("/");
  const zip = writeZip("kyoto.zip", {
    "kyoto/trip.json": strToU8(JSON.stringify(kyotoJson)),
    ...Object.fromEntries(Object.entries(kyotoPhotos).map(([name, fixture]) => [`kyoto/photos/${name}`, new Uint8Array(fixtureBytes(fixture))])),
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: zh.list.import, exact: true }).click();
  await (await chooser).setFiles(zip);
  const same = dialog(page, zh.tripDialogs.sameTitle);
  await expectChinese(page, same, tripNames);
  await shot(page, "zh-c-same-trip.png");

  await same.getByRole("button", { name: zh.tripDialogs.replace, exact: true }).click();
  const confirm = dialog(page, zh.tripDialogs.replaceTitle);
  await expect(confirm).toContainText(zh.tripDialogs.replaceNamedText("Kyoto weekend"));
  await expectChinese(page, confirm, tripNames);
  await shot(page, "zh-c-replace-trip.png");
});

test("shows Recently deleted and its confirm in Chinese", async ({ page }) => {
  await page.clock.setFixedTime(now);
  await askForChinese(page);
  await seed(page, { kyoto, lisbon }, { "kyoto/deleted.json": deletedFile(hoursAgo(2)), ...keptFile("kyoto") });
  await page.getByRole("button", { name: new RegExp(`^${zh.newTrip.recentlyDeleted}`) }).click();
  await expect(page.getByRole("heading", { name: zh.newTrip.recentlyDeleted })).toBeVisible();
  await expect(page.getByText(zh.bin.daysLeft(30))).toBeVisible();
  await expectChinese(page, page.locator("main"), tripNames, "Recently deleted");
  await shot(page, "zh-c-recently-deleted.png");

  await page.getByRole("button", { name: zh.tripDialogs.deleteNow, exact: true }).click();
  const confirm = dialog(page, zh.tripDialogs.forGoodNamed("Kyoto weekend"));
  await expect(confirm).toContainText(zh.tripDialogs.historyGoesToo);
  await expectChinese(page, confirm, tripNames);
  await shot(page, "zh-c-delete-for-good.png");
});

const clockNames = [camera, "Google Pixel 8", "Longshan Temple", "Botanical Garden", "Taipei clocks"];

test("lists the cameras and corrects a clock in Chinese", async ({ page }) => {
  await importClockFixtures(page, [...phoneFiles, ...sonyFiles]);
  await switchToChinese(page);
  await openTripMenu(page);
  await menuItem(page, zh.trip.cameraClocks).click();
  const list = dialog(page, zh.cameraClock.title);
  await expect(list).toContainText(zh.cameraClock.reference);
  await expectChinese(page, list, clockNames);
  await shot(page, "zh-c-camera-clocks.png");

  await list.getByRole("button", { name: new RegExp(`^${camera}`) }).click();
  const correct = dialog(page, zh.cameraClock.correctTitle);
  await expect(correct).toContainText(zh.cameraClock.suggestStartBehind.trim());
  await expect(correct).toContainText(zh.cameraClock.fromTo(5, "Longshan Temple", "Botanical Garden"));
  await expect(correct).toContainText("10月3日 週六 10:11 → 11:11");
  await expectChinese(page, correct, clockNames);
  await shot(page, "zh-c-correct-clock.png");
});

test("asks for a photo's real time in Chinese when no phone photo suggests one", async ({ page }) => {
  await openEditTrip(page, clockTrip);
  await importFiles(page, fixturePaths(sonyFiles.slice(0, 3)));
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await switchToChinese(page);
  await openTripMenu(page);
  await menuItem(page, zh.trip.cameraClocks).click();
  await dialog(page, zh.cameraClock.title).getByRole("button", { name: new RegExp(`^${camera}`) }).click();
  const correct = dialog(page, zh.cameraClock.correctTitle);
  await expect(correct).toContainText(zh.cameraClock.typeRealTime);
  await correct.getByLabel(zh.form.date, { exact: true }).fill("2027-01-01");
  await expect(correct).toContainText(zh.cameraClock.tooFar);
  await expectChinese(page, correct, clockNames);
  await shot(page, "zh-c-correct-clock-typed.png");
});

test("shows the kept location history in Chinese", async ({ page }) => {
  await keptTrip(page);
  await switchToChinese(page);
  await openTripMenu(page);
  await page.locator(".trip-menu-items").getByRole("button", { name: zh.trip.keptHistory("10月1日") }).click();
  const kept = dialog(page, zh.importSummary.historyTitle);
  await expect(kept).toContainText(zh.keptHistory.text("10月1日"));
  await expectChinese(page, kept);
  await shot(page, "zh-c-kept-history.png");
});

const accountPanel = (page: Page) => dialog(page, zh.account.button);
const accountButton = (page: Page) => page.getByRole("button", { name: zh.account.button, exact: true });
const email = "ana@example.com";

async function openPanel(page: Page): Promise<Locator> {
  if ((await accountPanel(page).count()) === 0) await accountButton(page).click();
  await expect(accountPanel(page)).toBeVisible();
  return accountPanel(page);
}

const panelNames = [email, "Google", ...tripNames];

test("signs in, asks about the device's trips and keeps them in Chinese", async ({ page }) => {
  await attachDrive(page.context(), sharedDrive());
  await askForChinese(page);
  await seed(page, { kyoto, lisbon });
  const panel = await openPanel(page);
  await expect(panel).toContainText(zh.sync.keepTrips("Google"));
  await expectChinese(page, panel, panelNames, "the panel");
  await shot(page, "zh-c-account-signed-out.png");

  await answerNext(page, { kind: "granted", email });
  await panel.getByRole("button", { name: zh.account.signInWith("Google") }).click();
  const question = dialog(page, zh.sync.question(2, email));
  await expectChinese(page, question, panelNames);
  await shot(page, "zh-c-account-question.png");

  await question.getByRole("button", { name: zh.sync.keepOnDevice }).click();
  await openPanel(page);
  await expect(accountPanel(page)).toContainText(zh.sync.keptHereOnly(2));
  await expectChinese(page, accountPanel(page), panelNames, "the panel");
  await shot(page, "zh-c-account-kept.png");
});

test("says how sync stands in Chinese: uploading, synced, pending and expired", async ({ page }) => {
  const shared = sharedDrive();
  holdAtUpload(shared, 2);
  await attachDrive(page.context(), shared);
  await askForChinese(page);
  await seed(page, { big: manyPhotos("big", "Kyoto weekend", 4), lisbon });
  await openPanel(page);
  await answerNext(page, { kind: "granted", email });
  await accountPanel(page).getByRole("button", { name: zh.account.signInWith("Google") }).click();
  await page.getByRole("button", { name: zh.sync.upload, exact: true }).click();
  await openPanel(page);
  await expect(accountPanel(page).getByRole("progressbar", { name: zh.edit.photos })).toBeVisible();
  await expectChinese(page, accountPanel(page), panelNames, "the panel");
  await shot(page, "zh-c-account-syncing.png");

  shared.release();
  await expect(accountPanel(page)).toContainText(/已於 \d{2}:\d{2} 同步/, { timeout: 20_000 });
  await expectChinese(page, accountPanel(page), panelNames, "the panel");
  await shot(page, "zh-c-account-synced.png");

  await goOffline(page, page.context());
  await accountButton(page).click();
  await page.getByRole("button", { name: zh.list.menuFor("Lisbon"), exact: true }).click();
  await page.getByRole("button", { name: /^重新命名/ }).click();
  const rename = dialog(page, zh.trip.rename);
  await rename.getByLabel(zh.form.name, { exact: true }).fill("Porto");
  await rename.getByRole("button", { name: zh.form.save }).click();
  await openPanel(page);
  await expect(accountPanel(page)).toContainText(zh.sync.pending(zh.sync.changed(1)));
  await expectChinese(page, accountPanel(page), [...panelNames, "Porto"], "the panel");
  await shot(page, "zh-c-account-offline.png");
});

test("says the sign-in has expired in Chinese after a reload", async ({ page }) => {
  await attachDrive(page.context(), sharedDrive());
  await seed(page, { kyoto });
  await signInAndUpload(page, email);
  await switchToChinese(page);
  const panel = await openPanel(page);
  // After a reload the token is gone, so a sync asks Google, which here says no.
  await answerNext(page, { kind: "refused", reason: "access revoked (test)" });
  await panel.getByRole("button", { name: zh.sync.syncNow }).click();
  await expect(panel).toContainText(zh.sync.expired);
  await expectChinese(page, panel, panelNames, "the panel");
  await shot(page, "zh-c-account-expired.png");
});

test("asks an old Android app to update in Chinese", async ({ page }) => {
  test.skip(!isPhone(), "the app is for Android phones only");
  await runInApp(page);
  await seed(page, { kyoto });
  await page.goto(inChinese(`/?served-at=${encodeURIComponent("https://alice.github.io/travelkept/")}`));
  const panel = await openPanel(page);
  await expect(panel).toContainText(zh.sync.installLatest);
  await expectChinese(page, panel, ["Android"], "the panel");
  await shot(page, "zh-c-account-update-app.png");
});

test("says a new version is ready in Chinese", async ({ page }) => {
  await page.goto(inChinese("/?update-ready"));
  const notice = page.getByRole("status").filter({ hasText: zh.update.ready });
  await expectChinese(page, notice, [], "the update notice");
  await shot(page, "zh-c-update.png");
});

test("says in Chinese that this browser cannot keep trips", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "storage", { value: undefined });
  });
  await page.goto(inChinese("/"));
  await expect(page.getByRole("heading", { name: zh.noStorage.title })).toBeVisible();
  await expectChinese(page, page.locator("main"), [], "the screen");
  await shot(page, "zh-c-no-storage.png");
});

/** Saves the image the preview holds, to be looked at. */
async function saveImage(page: Page, name: string): Promise<void> {
  const url = await page.locator("canvas.share-preview").evaluate((c) => (c as HTMLCanvasElement).toDataURL("image/png"));
  writeFileSync(test.info().outputPath(name), Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
}

const texts = async (page: Page) => (await shareModel(page))?.texts.map((t) => t.text) ?? [];

test("shares a trip as an image in Chinese, its own words and dates included", async ({ page }) => {
  await cityFromStart(page);
  await askForChinese(page);
  // The names are the user's and the places', so they are Chinese here too, to show on the image.
  const names: Record<string, string> = { t101: "台北一〇一", raohe: "饒河街夜市", beitou: "北投溫泉", pier: "駁二藝術特區" };
  const trip = taiwanTrip((places) => {
    for (const p of places) {
      const name = names[String(p.id)];
      if (name !== undefined) p.name = name;
    }
  });
  trip.trip.name = "台灣小旅行";
  trip.logs = (trip.logs as { id: string; title?: string }[]).map((l) => (l.id === "lraohe" ? { ...l, title: "宵夜" } : l));
  await openTaiwan(page, trip);
  await page.locator("header").getByRole("button", { name: zh.trip.share, exact: true }).click();
  const one = dialog(page, zh.share.chooseTitle);
  await expectChinese(page, one, [], "step 1");
  await one.getByRole("button", { name: zh.share.selectAll }).click();
  await expect(one).toContainText(`${zh.counts.logs(6)} · ${zh.counts.photos(8)}`);
  await expectChinese(page, one, [], "step 1");
  await shot(page, "zh-c-share-choose.png");

  await one.getByRole("button", { name: zh.share.next }).click();
  const two = dialog(page, zh.share.layout);
  await expect(two).toBeVisible();
  await expect.poll(() => texts(page)).toContainEqual(expect.stringMatching(/10月22日 – 23日 · 臺北市 · 高雄市 · 6 個停留點/));
  await shareShot(page, "zh-c-share-route.png");
  await expectChinese(page, two, [], "step 2, route");
  await saveImage(page, "zh-c-image-route.png");

  await two.getByRole("radio", { name: zh.share.postcard, exact: true }).click();
  await expect.poll(() => texts(page)).toContain("10月22日");
  await shareShot(page, "zh-c-share-postcard.png");
  await expectChinese(page, two, [], "step 2, postcard");
  await saveImage(page, "zh-c-image-postcard.png");

  await two.getByRole("radio", { name: zh.share.collage, exact: true }).click();
  await two.getByLabel(zh.share.caption).fill("秋天的台灣");
  await expect.poll(() => texts(page)).toContain("秋天的台灣");
  await shareShot(page, "zh-c-share-collage.png");
  await expectChinese(page, two, [], "step 2, collage");
  await saveImage(page, "zh-c-image-collage.png");
});

test("says in Chinese why a layout does not fit", async ({ page }) => {
  await createTrip(page);
  await importFiles(page, fixturePaths(["gps-and-zone.jpg"]));
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await switchToChinese(page);
  await page.locator("header").getByRole("button", { name: zh.trip.share, exact: true }).click();
  const one = dialog(page, zh.share.chooseTitle);
  await one.getByRole("button", { name: zh.share.selectAll }).click();
  await one.getByRole("button", { name: zh.share.next }).click();
  const two = dialog(page, zh.share.layout);
  await expect(two).toContainText(zh.share.needsPlaces);
  await expect(two).toContainText(zh.share.needsPhotos(3));
  await expectNoEnglish(page, { allow: ["Kyoto weekend", "Taipei"] }, two);
  await shareShot(page, "zh-c-share-unfit.png");
});

test("keeps both trips in Chinese, naming the new one with the Chinese suffix", async ({ page }) => {
  await askForChinese(page);
  await seed(page, { kyoto });
  await page.goto("/");
  const zip = writeZip("kyoto.zip", {
    "kyoto/trip.json": strToU8(JSON.stringify(kyotoJson)),
    ...Object.fromEntries(Object.entries(kyotoPhotos).map(([name, fixture]) => [`kyoto/photos/${name}`, new Uint8Array(fixtureBytes(fixture))])),
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: zh.list.import, exact: true }).click();
  await (await chooser).setFiles(zip);
  await dialog(page, zh.tripDialogs.sameTitle).getByRole("button", { name: zh.tripDialogs.keepBoth, exact: true }).click();
  // The copy is opened once written.
  await expect(page.locator("header")).toContainText("Kyoto weekend（副本）");
  await page.goto("/");
  await expect(page.getByText("Kyoto weekend（副本）", { exact: true })).toBeVisible();
  await expectChinese(page, page.locator("main"), tripNames, "the trip list");
  await shot(page, "zh-c-kept-copy.png");
});
