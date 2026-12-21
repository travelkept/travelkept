/** Runs `work` and gives its result; while it runs, the update notice holds Reload. */
export type Track = <T>(work: Promise<T>) => Promise<T>;

/**
 * A new version is waiting (spec/platform.md, "Working offline"). Reload starts it, and is held
 * while photos, an export, an imported trip, a delete, a rename or an added place are being processed, so an update never cuts off work.
 */
export function UpdateNotice({ busy, onReload }: { busy: boolean; onReload: () => void }) {
  return (
    <section className="update-notice" role="status">
      <div>
        <p className="update-text">A new version is ready</p>
        {busy && <p className="update-wait">Finish the import, export, delete or new place first</p>}
      </div>
      <button type="button" className="secondary" disabled={busy} onClick={onReload}>Reload</button>
    </section>
  );
}
