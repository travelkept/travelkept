import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { currentApkAddress } from "../platform";
import type { AccountSession } from "./account-session";
import { accountWords, type AccountAction } from "./account-words";
import { ErrorDetails, errorReport } from "./ErrorNotice";
import { plural } from "./format";
import { Dialog } from "./TripDialogs";

/**
 * The account button and the panel it opens (spec/features/sync.md, "Signing in"). The button shows
 * a person, or the account's initial with a dot for its status. The question about another
 * account's trips shows with it: whenever the list is opened, and again when the panel is. In an
 * Android app too old to sign in, the panel says to install the latest one.
 */
export function AccountButton({ account }: { account: AccountSession | "update-app" }) {
  const session = account === "update-app" ? undefined : account;
  const [open, setOpen] = useState(false);
  const [later, setLater] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      // Answering the question is not tapping away from the panel, though it is drawn outside it.
      if (e.target instanceof Node && !root.current?.contains(e.target) && !dialog.current?.contains(e.target)) setOpen(false);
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

  const question = later ? undefined : session?.question;
  return (
    <div ref={root} className="account">
      <button ref={button} type="button" className="account-button" aria-label="Account" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(!open); setLater(false); }}>
        {session?.email === undefined ? <PersonIcon /> : <span aria-hidden="true">{session.email.charAt(0).toUpperCase()}</span>}
        {session && session.status.kind !== "signed-out" && <span className="account-dot" data-status={session.status.kind} />}
      </button>
      {open && (session ? <AccountPanel account={session} /> : <UpdateAppPanel />)}
      {question && createPortal(
        <div ref={dialog}>
          <Dialog
            title={`Upload the ${String(question.trips)} ${plural(question.trips, "trip", "trips")} on this device to ${question.email}?`}
            onClose={() => { setLater(true); }}
            actions={
              <>
                <button type="button" className="quiet" onClick={() => { setLater(true); }}>Not now</button>
                <button type="button" className="secondary" onClick={() => { session?.answer("keep"); }}>Keep on this device</button>
                <button type="button" className="primary" onClick={() => { session?.answer("upload"); }}>Upload</button>
              </>
            }
          >
          </Dialog>
        </div>,
        document.body,
      )}
    </div>
  );
}

function AccountPanel({ account }: { account: AccountSession }) {
  const { signIn, email, status, kept } = account;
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
  const detail = status.kind === "failed" ? status.failure.detail : "";

  const button = (action: AccountAction) => {
    const look = action.quiet ? "secondary" : "primary";
    if ("href" in action) return <a className={look} href={action.href} target="_blank" rel="noreferrer">{action.label}</a>;
    const { does } = action;
    const asksGoogle = does === "sign-in" || does === "renew";
    const waiting = asksGoogle && (google === "preparing" || account.asking);
    return (
      <button
        type="button"
        className={look}
        disabled={waiting}
        aria-busy={waiting}
        onClick={() => {
          if (does === "retry") account.retry();
          else if (does === "update") account.checkForUpdate();
          // A tap that could not reach Google is already reported, and the next one tries again.
          else {
            account.connect(does === "renew", google === "ready").then(
              () => { setGoogle("ready"); },
              () => { setGoogle("failed"); },
            );
          }
        }}
      >
        {action.label}
      </button>
    );
  };

  return (
    <div className="account-panel" role="dialog" aria-label="Account">
      {email !== undefined && <p className="account-email">{email}</p>}
      {words !== undefined && <p className="account-words">{words}</p>}
      {detail !== "" && <div className="account-details"><ErrorDetails report={errorReport(words ?? "Couldn't sync", detail)} /></div>}
      {kept > 0 && <p className="account-words">{`${String(kept)} ${plural(kept, "trip", "trips")} kept on this device only`}</p>}
      {action && button(action)}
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
