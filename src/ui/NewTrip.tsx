import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Zone } from "../domain";
import { AccountButton } from "./Account";
import type { AccountSession } from "./account-session";
import { AppMenu } from "./AppMenu";
import type { Unopened } from "./address";
import { ErrorNotice, type ErrorReport } from "./ErrorNotice";
import { InstallNote, useInstallHint } from "./Install";
import { useWords } from "./language-context";
import { brands } from "./words";

/**
 * Creating a trip (spec/features/trips.md): a name, which is required, and a home zone prefilled
 * with the device's. The identifier is the app's business, so it is not asked for. Beside it,
 * importing a trip ("Exporting a trip"), whose failure `error` shows above the form, left as it was.
 * `onCreate` and `onImport` report their own failures; the form only waits for them. Until the app
 * is installed, how to install it shows between that error and the form (spec/platform.md, "Installing").
 * Opened from the trip list, `onBack` is the way back to it.
 */
export function NewTrip({ deviceZone, error, unopened, onCreate, onImport, onBack, onRecentlyDeleted, account, onError }: {
  deviceZone: Zone;
  error: ErrorReport | undefined;
  /** The address named a trip that could not be opened. */
  unopened: Unopened | undefined;
  onCreate: (name: string, homeZone: Zone) => Promise<void>;
  onImport: (zip: File) => Promise<void>;
  onBack?: (() => void) | undefined;
  /** Given while Recently deleted holds a trip, so the last one deleted can still be restored. */
  onRecentlyDeleted?: (() => void) | undefined;
  /**
   * Given on a device with no trip, where this form stands in for the list: signed out it offers
   * sign-in, so the trips can be brought back, and signed in it has the list's account button.
   */
  account?: AccountSession | undefined;
  onError: (report: ErrorReport) => void;
}) {
  const words = useWords();
  const [name, setName] = useState("");
  const initialZone = deviceZone.kind === "iana" ? deviceZone.name : "UTC";
  const [zone, setZone] = useState(initialZone);
  const [missingName, setMissingName] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), zone: useId(), hint: useId() };
  const picker = useRef<HTMLInputElement>(null);
  const installHint = useInstallHint();
  // A list rather than free text, so only a zone the browser knows can be chosen.
  const zones = useMemo(() => [...new Set([initialZone, ...Intl.supportedValuesOf("timeZone")])].sort(), [initialZone]);

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed === "") {
      setMissingName(true);
      return;
    }
    setBusy(true);
    void onCreate(trimmed, { kind: "iana", name: zone }).finally(() => { setBusy(false); });
  };

  return (
    <main className="new-trip">
      {onBack && <button type="button" className="back-to-list" onClick={onBack}>{words.newTrip.back}</button>}
      {/* Standing in for the list, on a device with no trip, it has the list's menu too. */}
      {!onBack && (
        <div className="new-trip-corner">
          <AppMenu onError={onError} />
          {account?.email !== undefined && <AccountButton account={account} />}
        </div>
      )}
      {error && <ErrorNotice report={error} />}
      {unopened && <p className="list-notice" role="status">{words.unopened[unopened]}</p>}
      {installHint && <InstallNote hint={installHint} />}
      <form
        className="new-trip-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h1>{words.newTrip.title}</h1>
        <label htmlFor={ids.name}>{words.newTrip.name}</label>
        <input
          id={ids.name}
          value={name}
          autoComplete="off"
          aria-invalid={missingName}
          aria-describedby={missingName ? ids.hint : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setMissingName(false);
          }}
        />
        {missingName && <p id={ids.hint} className="field-hint">{words.newTrip.nameMissing}</p>}
        <label htmlFor={ids.zone}>{words.newTrip.homeZone}</label>
        <select id={ids.zone} value={zone} onChange={(e) => { setZone(e.target.value); }}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        <p className="field-note">{words.newTrip.zoneNote}</p>
        <div className="new-trip-actions">
          <button type="submit" className="primary" disabled={busy}>{words.newTrip.create}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => picker.current?.click()}>{words.newTrip.import}</button>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Cleared so choosing the same file again, after fixing it, still opens it.
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            void onImport(file).finally(() => { setBusy(false); });
          }}
        />
        {account && account.email === undefined && <SignInLink account={account} />}
        {onRecentlyDeleted && <button type="button" className="bin-row" disabled={busy} onClick={onRecentlyDeleted}>{words.newTrip.recentlyDeleted}</button>}
      </form>
    </main>
  );
}

/**
 * "Sign in with Google" on the form (spec/features/trips.md, "Creating a trip"). As in the account
 * panel, nothing goes to Google before the user looks at signing in: its script is fetched once the
 * pointer or focus reaches the link, so a tap can usually open Google's window at once, and a tap
 * that comes first fetches it then.
 */
function SignInLink({ account }: { account: AccountSession }) {
  const [google, setGoogle] = useState<"idle" | "preparing" | "ready" | "failed">("idle");
  const words = useWords();
  const { signIn } = account;
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const prepare = () => {
    if (google !== "idle") return;
    setGoogle("preparing");
    signIn.prepare().then(
      () => { if (live.current) setGoogle("ready"); },
      () => { if (live.current) setGoogle("failed"); },
    );
  };

  return (
    <button
      type="button"
      className="bin-row sign-in-link"
      disabled={account.asking}
      onPointerEnter={prepare}
      onPointerDown={prepare}
      onFocus={prepare}
      onClick={() => {
        // A tap that could not reach Google is already reported, and the next one tries again.
        account.connect(false, google === "ready").then(
          () => { if (live.current) setGoogle("ready"); },
          () => { if (live.current) setGoogle("failed"); },
        );
      }}
    >
      {words.account.signInWith(brands.google)}
    </button>
  );
}
