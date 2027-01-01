import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { currentApkAddress } from "../platform";
import type { AccountSession } from "./account-session";
import { accountWords, percent, type AccountAction } from "./account-words";
import { currentWords } from "./current-words";
import { ErrorDetails, errorReport } from "./ErrorNotice";
import { Dialog } from "./TripDialogs";
import { useLanguage, useWords } from "./language-context";
import { brands } from "./words";

/**
 * The account button and the panel it opens (spec/features/sync.md, "Signing in"). The button shows
 * a person, or the account's initial with a dot for its status. The question about another
 * account's trips shows with it: whenever the list is opened, and again when the panel is. In an
 * Android app too old to sign in, the panel says to install the latest one.
 */
export function AccountButton({ account }: { account: AccountSession | "update-app" }) {
  const words = useWords();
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
  // Putting the question off closes the panel under it too, so that opening the panel asks again.
  const putOff = () => {
    setLater(true);
    setOpen(false);
  };
  return (
    <div ref={root} className="account">
      <button ref={button} type="button" className="account-button" aria-label={words.account.button} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(!open); setLater(false); }}>
        {session?.email === undefined ? <PersonIcon /> : <span aria-hidden="true">{session.email.charAt(0).toUpperCase()}</span>}
        {session && session.status.kind !== "signed-out" && <span className="account-dot" data-status={session.status.kind} data-timed={(session.status.kind === "synced" && session.status.at !== undefined) || undefined} />}
      </button>
      {/* A phone dims the page behind the sheet; a tap there closes it and reaches nothing under it. */}
      {open && <div className="account-scrim" onClick={() => { setOpen(false); }} />}
      {open && (session ? <AccountPanel account={session} onAsk={() => { setLater(false); }} /> : <UpdateAppPanel />)}
      {question && createPortal(
        <div ref={dialog}>
          <Dialog
            title={words.sync.question(question.trips, question.email)}
            onClose={putOff}
            actions={
              <>
                <button type="button" className="quiet" onClick={putOff}>{words.sync.notNow}</button>
                <button type="button" className="secondary" onClick={() => { session?.answer("keep"); }}>{words.sync.keepOnDevice}</button>
                <button type="button" className="primary" onClick={() => { session?.answer("upload"); }}>{words.sync.upload}</button>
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

/** Tells the panel to look again when the device goes offline or comes back. */
function onConnection(changed: () => void) {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

function AccountPanel({ account, onAsk }: { account: AccountSession; onAsk: () => void }) {
  const language = useLanguage();
  const catalogue = useWords();
  const { signIn, email, status, kept, needsTap, syncingTrip } = account;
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

  const online = useSyncExternalStore(onConnection, account.isOnline);
  const { words, action } = accountWords(status, language);
  const detail = status.kind === "failed" ? status.failure.detail : "";

  const connect = (renew: boolean) => {
    // A tap that could not reach Google is already reported, and the next one tries again.
    account.connect(renew, google === "ready").then(
      () => { setGoogle("ready"); },
      () => { setGoogle("failed"); },
    );
  };
  // Called within the tap, so that Google's window can open from it.
  const sync = () => {
    // Nothing syncs while the question waits, so a tap on a sync asks it again.
    if (account.question) onAsk();
    else if (needsTap) connect(true);
    else account.syncNow();
  };
  const waitsForGoogle = google === "preparing" || account.asking;

  const button = (action: AccountAction) => {
    const look = action.quiet ? "secondary" : "primary";
    if ("href" in action) return <a className={look} href={action.href} target="_blank" rel="noreferrer">{action.label}</a>;
    const { does } = action;
    const asksGoogle = does === "sign-in" || (needsTap && does !== "update");
    const waiting = asksGoogle && waitsForGoogle;
    return (
      <button
        type="button"
        className={look}
        disabled={waiting}
        aria-busy={waiting}
        onClick={() => {
          if (does === "sign-in") connect(false);
          else if (does === "update") account.checkForUpdate();
          else sync();
        }}
      >
        {action.label}
      </button>
    );
  };

  const photos = status.kind === "syncing" ? status.photos : undefined;
  return (
    <div className="account-panel" role="dialog" aria-label={catalogue.account.button}>
      <div className="sheet-handle" aria-hidden="true" />
      {email !== undefined && <p className="account-email">{email}</p>}
      {words !== undefined && <p className="account-words">{words}</p>}
      {status.kind === "syncing" && photos && (
        <>
          <div className="account-progress" role="progressbar" aria-label={catalogue.edit.photos} aria-valuemin={0} aria-valuenow={photos.done} aria-valuemax={photos.total}>
            <span style={{ width: `${String(percent(photos))}%` }} />
          </div>
          <p className="account-words">{status.total > 1 ? catalogue.sync.tripProgress(syncingTrip ?? "", Math.min(status.done + 1, status.total), status.total) : syncingTrip}</p>
        </>
      )}
      {detail !== "" && <div className="account-details"><ErrorDetails report={errorReport(words ?? currentWords().errors.sync, detail)} /></div>}
      {kept > 0 && (
        <>
          <p className="account-words">{catalogue.sync.keptHereOnly(kept)}</p>
          <button
            type="button"
            className="secondary"
            disabled={needsTap && waitsForGoogle}
            onClick={() => {
              account.uploadKept();
              sync();
            }}
          >
            {catalogue.sync.uploadThem}
          </button>
        </>
      )}
      {/* Offline there is nothing a sync could do. */}
      {action && !("does" in action && action.does === "sync" && !online) && button(action)}
      {email !== undefined && <button type="button" className="secondary" onClick={account.signOut}>{catalogue.sync.signOut}</button>}
    </div>
  );
}

/** A missing capability is said plainly, with where to get it (spec/platform.md, "The Android app"). */
function UpdateAppPanel() {
  const words = useWords();
  const download = currentApkAddress();
  return (
    <div className="account-panel" role="dialog" aria-label={words.account.button}>
      <p className="account-words">{words.sync.installLatest}</p>
      {/* A site whose address does not say where the app is downloaded has no link to give. */}
      {download !== undefined && <a href={download}>{words.install.getApp(brands.android)}</a>}
    </div>
  );
}

function PersonIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
  );
}
