import { inAndroidApp } from "./android-app";

/**
 * How this platform signs in to Google (spec/platform.md, "The Android app"). Google refuses its
 * web sign-in inside the app's embedded page, so there is none there.
 */
// TODO: the Android bridge's native sign-in becomes a third case.
export function howToSignIn(): "web" | "none" {
  return inAndroidApp() ? "none" : "web";
}
