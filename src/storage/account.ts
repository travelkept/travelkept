// The account signed in on this device (spec/features/sync.md, "Signing in"): its email only, never
// a token. A setting of this device like the card size, so never synced or exported.
const KEY = "travelkept.account";

/** The remembered email, and none where the device's storage cannot be read. */
export function readAccount(store?: Pick<Storage, "getItem">): string | undefined {
  try {
    // Reaching for localStorage can itself throw, so it is inside the try.
    return (store ?? localStorage).getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Throws when the device cannot keep it, for the screen to say so. */
export function saveAccount(email: string, store?: Pick<Storage, "setItem">): void {
  (store ?? localStorage).setItem(KEY, email);
}

export function forgetAccount(store?: Pick<Storage, "removeItem">): void {
  (store ?? localStorage).removeItem(KEY);
}
