import { useEffect, useRef, useState } from "react";
import { accountStatus, TOKEN_MARGIN_MS, type Account, type AccountStatus } from "../domain";
import type { SignIn, SignInAnswer } from "../providers";
import { forgetAccount, readAccount, saveAccount } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";

export interface AccountSession {
  signIn: SignIn;
  email: string | undefined;
  status: AccountStatus;
  /**
   * Asks Google, from a tap: `renew` for the account shown, otherwise whichever the user chooses.
   * `ready` says `prepare` has resolved, so the window can be asked for within the tap itself.
   */
  connect: (renew: boolean, ready: boolean) => Promise<void>;
  signOut: () => void;
  /** Google's window is open from a tap, so another tap waits, even after the panel was closed. */
  asking: boolean;
}

/**
 * The account signed in, held above the screens so its token lasts while the user moves between
 * them. None where sign-in is not offered.
 */
export function useAccount(signIn: SignIn | undefined, onError: (report: ErrorReport) => void): AccountSession | undefined {
  const [account, setAccount] = useState<Account | undefined>(() => {
    const email = readAccount();
    return email === undefined ? undefined : { email };
  });
  const [asking, setAsking] = useState(false);
  // Raised on signing out, so an answer still on its way does not sign back in.
  const signedOut = useRef(0);

  // Renders again when the token runs out, so "Tap to sync" shows with nothing else happening.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (account?.token === undefined) return;
    const wait = account.token.expiresAt - TOKEN_MARGIN_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => { setTick((n) => n + 1); }, wait);
    return () => { clearTimeout(timer); };
  }, [account, tick]);

  if (!signIn) return undefined;

  const take = (answer: SignInAnswer, hint: string | undefined) => {
    switch (answer.kind) {
      case "closed":
        return;
      case "refused":
        // A refused renewal is told by the status. A refused choice would otherwise say nothing.
        if (hint === undefined) onError(errorReport("Couldn't sign in with Google", answer.reason, "Google didn't give access to Drive"));
        else setAccount({ email: hint, expired: true });
        return;
      case "granted": {
        // A renewal for another account than the one shown is not taken.
        if (hint !== undefined && answer.email !== hint) {
          setAccount({ email: hint, expired: true });
          return;
        }
        setAccount({ email: answer.email, token: { value: answer.token, expiresAt: answer.expiresAt } });
        try {
          saveAccount(answer.email);
        } catch (e) {
          onError(errorReport("Couldn't remember your account on this device", e));
        }
      }
    }
  };

  const connect = async (renew: boolean, ready: boolean) => {
    setAsking(true);
    try {
      await ask(renew, ready);
    } finally {
      setAsking(false);
    }
  };

  const ask = async (renew: boolean, ready: boolean) => {
    const hint = renew ? account?.email : undefined;
    const before = signedOut.current;
    if (!ready) {
      try {
        await signIn.prepare();
      } catch (e) {
        onError(errorReport("Couldn't reach Google to sign in", e));
        throw e;
      }
    }
    try {
      const answer = await signIn.request(hint);
      if (signedOut.current === before) take(answer, hint);
    } catch (e) {
      onError(errorReport("Couldn't sign in with Google", e));
    }
  };

  const signOut = () => {
    signedOut.current += 1;
    try {
      forgetAccount();
    } catch (e) {
      onError(errorReport("Couldn't sign out", e));
      return;
    }
    signIn.signOut?.(account?.email);
    setAccount(undefined);
  };

  // TODO: the sync PR passes the count of changes waiting on this device. Until then nothing waits,
  // so a token that ran out stays quiet and "Tap to sync" never shows (spec/features/sync.md,
  // "Renewing in a browser").
  const changes = 0;
  return { signIn, email: account?.email, status: accountStatus(account, Date.now(), changes), connect, signOut, asking };
}
