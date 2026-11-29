import { expect, test } from "@playwright/test";
import { folderContract } from "../../src/storage/folder-contract";

// The Folder contract against the browser's real file storage. The in-memory folder runs the same
// checks in Vitest (src/storage/folder-contract.test.ts).
folderContract.forEach(({ name }, index) => {
  test(`deviceFolder ${name}`, async ({ page }) => {
    await page.goto("/");
    const error = await page.evaluate(async (index) => {
      // Loaded from the dev server, as the app loads them; a computed path keeps the type checker
      // from resolving it on disk.
      const dev = (file: string) => `/src/storage/${file}`;
      const { folderContract } = (await import(dev("folder-contract.ts"))) as typeof import("../../src/storage/folder-contract");
      const { deviceFolder } = (await import(dev("device-folder.ts"))) as typeof import("../../src/storage/device-folder");
      const top = await navigator.storage.getDirectory();
      // Each check starts from an empty folder of its own.
      const own = await top.getDirectoryHandle(`contract-${String(index)}`, { create: true });
      try {
        await folderContract[index]?.check(deviceFolder(own));
        return undefined;
      } catch (e) {
        return String(e);
      }
    }, index);
    expect(error).toBeUndefined();
  });
});
