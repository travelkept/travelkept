import { useEffect, useId, useSyncExternalStore } from "react";
import { currentApkAddress, currentInstallHint, onInstallChange, promptInstall, type InstallHint } from "../platform";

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
  if (hint === "get-android-app") {
    return (
      <div className="install-steps">
        <a href={currentApkAddress()}>Get the Android app</a>
        <p>Photo locations are kept only in the app. Trips made here stay in this browser.</p>
      </div>
    );
  }
  return hint === "share-to-home-screen" ? (
    <p className="install-steps">
      Add this app to your home screen to keep your trips. Tap Share, then Add to Home Screen. Trips made here in the browser stay in the browser.
    </p>
  ) : (
    <p className="install-steps">
      Add this app to the Dock to keep your trips. Choose File, then Add to Dock. Trips made here in the browser stay in the browser.
    </p>
  );
}

/** Above the new-trip form until the app is installed: the browser's prompt, or the steps. */
export function InstallNote({ hint }: { hint: InstallHint }) {
  return (
    <section className="install-note">
      {hint === "prompt" ? (
        <>
          <p className="install-steps">Install the app to keep your trips on this device.</p>
          <button type="button" className="secondary" onClick={() => { void promptInstall(); }}>Install app</button>
        </>
      ) : (
        <Steps hint={hint} />
      )}
    </section>
  );
}

/** The steps opened from the trip menu, for a user who already has a trip. */
export function InstallDialog({ hint, onClose }: { hint: Exclude<InstallHint, "prompt">; onClose: () => void }) {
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
        <h2 id={titleId}>Install TravelKept</h2>
        <Steps hint={hint} />
        <div className="summary-actions">
          <button type="button" className="secondary" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  );
}
