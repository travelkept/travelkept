import { useEffect, useRef, useState } from "react";
import type { AccountSession } from "./account-session";
import { accountWords } from "./account-words";

/**
 * The account button and the panel it opens (spec/features/sync.md, "Signing in"). The button shows
 * a person, or the account's initial with a dot for its status.
 */
export function AccountButton({ account }: { account: AccountSession }) {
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
        {account.email === undefined ? <PersonIcon /> : <span aria-hidden="true">{account.email.charAt(0).toUpperCase()}</span>}
        {account.status.kind !== "signed-out" && <span className="account-dot" data-status={account.status.kind} />}
      </button>
      {open && <AccountPanel account={account} />}
    </div>
  );
}

function AccountPanel({ account }: { account: AccountSession }) {
  const { signIn, email, status } = account;
  const [google, setGoogle] = useState<"preparing" | "ready" | "failed">("preparing");
  // While Google's window is open, so a second tap does not ask twice.
  const [asking, setAsking] = useState(false);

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
          disabled={google === "preparing" || asking}
          aria-busy={google === "preparing" || asking}
          onClick={() => {
            setAsking(true);
            // A tap that could not reach Google is already reported, and the next one tries again.
            account.connect(action.renew, google === "ready").then(
              () => { setGoogle("ready"); },
              () => { setGoogle("failed"); },
            ).finally(() => { setAsking(false); });
          }}
        >
          {action.label}
        </button>
      )}
      {email !== undefined && <button type="button" className="secondary" onClick={account.signOut}>Sign out</button>}
    </div>
  );
}

function PersonIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></svg>
  );
}
