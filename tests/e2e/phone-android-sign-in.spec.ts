import { expect, test } from "@playwright/test";
import { runInApp } from "./android-helpers";
import { createTrip } from "./import-helpers";

// spec/features/sync.md, "Signing in": in the Android app sign-in is Android's own, since Google
// refuses its web sign-in inside the app's embedded page (spec/platform.md, "The Android app").
// Until the app's bridge offers sign-in, the page there offers none: no account button, and the
// list works as before. Nothing reaches Google.
test.use({ timezoneId: "Asia/Taipei" });

test("offers no account button inside the Android app", async ({ page, context }) => {
  const google: string[] = [];
  await context.route(/^https?:\/\/([^/]*\.)?(accounts\.google\.com|googleapis\.com)(:\d+)?\//, (route) => {
    google.push(route.request().url());
    return route.abort();
  });
  await runInApp(page);
  await createTrip(page, "Kyoto weekend");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByText("Kyoto weekend")).toBeVisible();

  await expect(page.getByRole("button", { name: "Account" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Account" })).toHaveCount(0);
  expect(google).toEqual([]);
});

// The same page in a browser on the same phone does offer it, so the test above is about the app.
test("offers the account button in the phone's browser", async ({ page }) => {
  await createTrip(page, "Kyoto weekend");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
});
