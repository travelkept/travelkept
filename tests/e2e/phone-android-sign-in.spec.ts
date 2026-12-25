import { expect, test } from "@playwright/test";
import { runInApp } from "./android-helpers";
import { accountButton, guardGoogle, openList, panel, tripName } from "./sign-in-shared";

// spec/features/sync.md, "Signing in": in the Android app sign-in is Android's own, since Google
// refuses its web sign-in inside the app's embedded page (spec/platform.md, "The Android app").
// Until the app's bridge offers sign-in, the page there offers none: no account button, and the
// list works as before.
test.use({ timezoneId: "Asia/Taipei" });

guardGoogle();

test("offers no account button inside the Android app", async ({ page }) => {
  await runInApp(page);
  await openList(page);
  await expect(page.getByText(tripName)).toBeVisible();

  await expect(accountButton(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

// The same page in a browser on the same phone does offer it, so the test above is about the app.
test("offers the account button in the phone's browser", async ({ page }) => {
  await openList(page);
  await expect(accountButton(page)).toBeVisible();
});
