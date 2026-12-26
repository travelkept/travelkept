import { useEffect, useRef, useState } from "react";
import { currentApkAddress } from "../platform";
import type { AccountSession } from "./account-session";
import { accountWords } from "./account-words";

/**
 * The account button and the panel it opens (spec/features/sync.md, "Signing in"). The button shows
 * a person, or the account's initial with a dot for its status. In an Android app too old to sign
 * in, the panel says to install the latest one.
 */
export function AccountButton({ account }: { account: AccountSession | "update-app" }) {
  const session = account === "update-app" ? undefined : account;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="account">
      <button ref={button} type="button" className="account-button" aria-label="Account" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        {session?.email === undefined ? <PersonIcon /> : <span aria-hidden="true">{session.email.charAt(0).toUpperCase()}</span>}
        {session && session.status.kind !== "signed-out" && <span className="account-dot" data-status={session.status.kind} />}
      </button>
      {open && (session ? <AccountPanel account={session} /> : <UpdateAppPanel />)}
    </div>
  );
}

function AccountPanel({ account }: { account: AccountSession }) {
  const { signIn, email, status } = account;
  const [google, setGoogle] = useState<"preparing" | "ready" | "failed">("preparing");

  // Google's script is fetched only once the panel is open, so nothing goes to Google before the
  // user looks at signing in. A failure is said when a button is tapped, not before.
  useEffect(() => {
    let live = true;
    signIn.prepare().then(
      () => { if (live) setGoogle("ready"); },
      () => { if (live) setGoogle("failed"); },
    );
    return () => { live = false; };
  }, [signIn]);

  const { words, action } = accountWords(status);
  return (
    <div className="account-panel" role="dialog" aria-label="Account">
      {email !== undefined && <p className="account-email">{email}</p>}
      {words !== undefined && <p className="account-words">{words}</p>}
      {action && (
        <button
          type="button"
          className={action.quiet ? "secondary" : "primary"}
          disabled={google === "preparing" || account.asking}
          aria-busy={google === "preparing" || account.asking}
          onClick={() => {
            // A tap that could not reach Google is already reported, and the next one tries again.
            account.connect(action.renew, google === "ready").then(
              () => { setGoogle("ready"); },
              () => { setGoogle("failed"); },
            );
          }}
        >
          {action.label}
        </button>
      )}
      {email !== undefined && <button type="button" className="secondary" onClick={account.signOut}>Sign out</button>}
    </div>
  );
}

/** A missing capability is said plainly, with where to get it (spec/platform.md, "The Android app"). */
function UpdateAppPanel() {
  const download = currentApkAddress();
  return (
    <div className="account-panel" role="dialog" aria-label="Account">
      <p className="account-words">To sign in, install the latest app</p>
      {/* A site whose address does not say where the app is downloaded has no link to give. */}
      {download !== undefined && <a href={download}>Get the Android app</a>}
    </div>
  );
}

function PersonIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
  );
}
