import { useId, useMemo, useState } from "react";
import type { Zone } from "../domain";

/**
 * Creating a trip (spec/features/trips.md): a name, which is required, and a home zone prefilled
 * with the device's. The identifier is the app's business, so it is not asked for. `onCreate`
 * reports its own failures; the form only waits for it.
 */
export function NewTrip({ deviceZone, onCreate }: { deviceZone: Zone; onCreate: (name: string, homeZone: Zone) => Promise<void> }) {
  const [name, setName] = useState("");
  const initialZone = deviceZone.kind === "iana" ? deviceZone.name : "UTC";
  const [zone, setZone] = useState(initialZone);
  const [missingName, setMissingName] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), zone: useId(), hint: useId() };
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
      <form
        className="new-trip-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h1>New trip</h1>
        <label htmlFor={ids.name}>Name</label>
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
        {missingName && <p id={ids.hint} className="field-hint">Give the trip a name</p>}
        <label htmlFor={ids.zone}>Home zone</label>
        <select id={ids.zone} value={zone} onChange={(e) => { setZone(e.target.value); }}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
        <p className="field-note">Fills in the time of photos that carry no zone of their own.</p>
        <button type="submit" className="primary" disabled={busy}>Create trip</button>
      </form>
    </main>
  );
}
