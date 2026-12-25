import { expect, test } from "@playwright/test";
import { openTodo } from "./edit-helpers";
import { namePlaces } from "./poi-helpers";
import { todaiji } from "./group-demo-shared";

test("the demo's to-do list shows the usual rows", async ({ page }) => {
  await page.goto("/?demo");
  await expect(todaiji(page)).toBeVisible();
  await openTodo(page);
  await expect(namePlaces(page)).toBeVisible();
  await expect(namePlaces(page)).not.toContainText("unnamed stop");
  await expect(page.getByRole("button", { name: "Fine as is", exact: true })).toHaveCount(0);
});
