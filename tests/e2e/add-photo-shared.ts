import { expect, type Locator, type Page } from "@playwright/test";
import { logById } from "./card-helpers";
import { editTrip, type EditPhoto, type EditTrip } from "./edit-helpers";
import { fixturePaths, sha256 } from "./import-helpers";

// Steps shared by both-add-photo.spec.ts and one-add-photo.spec.ts.

export const card = logById;

const addPhotoButton = (form: Locator) => form.getByRole("button", { name: "Add photo", exact: true });

/** A new photo's tile, by its own time: "New photo, 10:10". */
export const newTile = (form: Locator, hhmm: string) => {
  const name = `New photo, ${hhmm}`;
  return form.getByRole("img", { name, exact: true }).or(form.getByLabel(name, { exact: true }));
};

export const newTiles = (form: Locator) => form.getByRole("img", { name: /^New photo, / }).or(form.getByLabel(/^New photo, /));

/** The "new" marks shown on the form's new photos. */
export const newMarks = (form: Locator) => form.getByText("new", { exact: true });

export const line = (form: Locator, text: string) => form.getByText(text, { exact: true });

/** Opens the picker from the form's "Add photo" and chooses `files` (fixture names) in it. */
export async function addPhotos(page: Page, form: Locator, files: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await addPhotoButton(form).click();
  const picker = await chooser;
  // The same picker "Import photos" opens: photos, several at once.
  expect(picker.isMultiple()).toBe(true);
  expect(await picker.element().getAttribute("accept")).toContain("image/");
  await picker.setFiles(fixturePaths(files));
}

/**
 * `editTrip` with some photos' content made that of a fixture, so choosing the fixture chooses a
 * photo already in the trip ("Duplicates"):
 * - m1, morning's 10:00 at the Temple, is gps-and-zone.jpg;
 * - m3, morning's 10:20 at the Temple, is visit-a-fourth.jpg;
 * - l1, lunch's only photo at the Garden, is large.jpg;
 * - b2, burst's 15:04 with no place, is no-gps-burst.jpg.
 */
const sameAs: Record<string, string> = { m1: "gps-and-zone.jpg", m3: "visit-a-fourth.jpg", l1: "large.jpg", b2: "no-gps-burst.jpg" };

export const dupTrip: EditTrip = { ...editTrip, photos: editTrip.photos.map((p): EditPhoto => (sameAs[p.id] ? { ...p, contentHash: sha256(sameAs[p.id] ?? "") } : p)) };
