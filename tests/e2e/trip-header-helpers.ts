import type { Page } from "@playwright/test";

/**
 * The line under the trip's name in its header: its dates and log count. Read it with
 * `{ useInnerText: true }`, since it holds the dates both with weekdays (a desktop) and without (a
 * phone), only one of them shown (spec/features/timeline.md).
 */
export const tripDates = (page: Page) => page.locator(".trip-title > span");
