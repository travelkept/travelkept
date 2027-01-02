import { useEffect, useId, useSyncExternalStore } from "react";
import { currentApkAddress, currentInstallHint, onInstallChange, promptInstall, type InstallHint } from "../platform";
import { useWords } from "./language-context";
import { useMenuDialog, type MenuItem } from "./Menu";
import { brands } from "./words";

/** How to install the app here, kept current as the browser offers or the user answers. */
export function useInstallHint(): InstallHint | undefined {
  return useSyncExternalStore(onInstallChange, currentInstallHint);
}

/**
 * The steps for a browser without its own install prompt (spec/platform.md, "Installing"), in one
 * paragraph so it reads as one text. An app added to an iPhone's home screen or a Mac's Dock keeps
 * its own storage, so the steps say that trips made in the browser stay there.
 */
function Steps({ hint }: { hint: Exclude<InstallHint, "prompt"> }) {
  const words = useWords();
  if (hint === "get-android-app") {
    return (
      <div className="install-steps">
        <a href={currentApkAddress()}>{words.install.getApp(brands.android)}</a>
        <p>{words.install.appNote}</p>
      </div>
    );
  }
  return <p className="install-steps">{hint === "share-to-home-screen" ? words.install.homeScreenSteps : words.install.dockSteps(brands.dock)}</p>;
}

/** Above the new-trip form until the app is installed: the browser's prompt, or the steps. */
export function InstallNote({ hint }: { hint: InstallHint }) {
  const words = useWords();
  return (
    <section className="install-note">
      {hint === "prompt" ? (
        <>
          <p className="install-steps">{words.install.note}</p>
          <button type="button" className="secondary" onClick={() => { void promptInstall(); }}>{words.install.install}</button>
        </>
      ) : (
        <Steps hint={hint} />
      )}
    </section>
  );
}

/**
 * The menu's install item, if there is one, and the steps it opens, for a user who already has a
 * trip (spec/platform.md, "Saying how to install"): `dialog` is drawn beside the menu.
 */
export function useInstallItem() {
  const hint = useInstallHint();
  const words = useWords();
  const { open, show, close } = useMenuDialog();
  const items: MenuItem[] = hint
    ? [{ label: hint === "get-android-app" ? words.install.getApp(brands.android) : words.install.install, onChoose: () => { if (hint === "prompt") void promptInstall(); else show(); } }]
    : [];
  const dialog = open && hint && hint !== "prompt" && <InstallDialog hint={hint} onClose={close} />;
  return { items, dialog };
}

function InstallDialog({ hint, onClose }: { hint: Exclude<InstallHint, "prompt">; onClose: () => void }) {
  const words = useWords();
  const titleId = useId();

  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("keydown", close); };
  }, [onClose]);

  return (
    <div className="scrim">
      <section className="summary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id={titleId}>{words.install.title}</h2>
        <Steps hint={hint} />
        <div className="summary-actions">
          <button type="button" className="secondary" onClick={onClose}>{words.install.close}</button>
        </div>
      </section>
    </div>
  );
}
