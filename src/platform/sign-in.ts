import { appCanSignIn, inAndroidApp } from "./android-app";

/**
 * How this platform signs in to Google (spec/platform.md, "The Android app"). Google refuses its
 * web sign-in inside the app's embedded page, so there the app signs in with Android's own, unless
 * the phone has no Google Play services ("none") or the installed app is too old to ("update-app").
 */
export async function howToSignIn(): Promise<"web" | "app" | "none" | "update-app"> {
  if (!inAndroidApp()) return "web";
  const can = await appCanSignIn();
  if (can === undefined) return "update-app";
  return can ? "app" : "none";
}
