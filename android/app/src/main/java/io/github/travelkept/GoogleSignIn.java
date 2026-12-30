package io.github.travelkept;

import android.accounts.Account;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.widget.Toast;

import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;

import java.util.Arrays;
import java.util.List;

/**
 * Android's own Google authorization, for the page's sign-in (spec/drive-spike.md, "Sign-in in the
 * Android app"). It asks for the same scopes as the web and hands back an access token, which the
 * app keeps nowhere: the page holds it in memory. No client ID is in the app: Google matches the
 * app to the project's Android client by its package name and the SHA-1 of its signing key, so
 * only the signed release can sign in.
 */
final class GoogleSignIn {
    /** What the page is told about one request. Called on the main thread. */
    interface Answer {
        void granted(String token);

        void refused(String reason);

        /** The user backed out of Google's sheet. */
        void closed();

        void failed(String message);
    }

    static final List<Scope> SCOPES = Arrays.asList(
            new Scope("https://www.googleapis.com/auth/drive.appdata"),
            new Scope("https://www.googleapis.com/auth/drive.file"),
            new Scope("email"));

    private final Activity activity;
    private final int requestCode;
    /** The request waiting on Google's sheet. */
    private Answer waiting;

    GoogleSignIn(Activity activity, int requestCode) {
        this.activity = activity;
        this.requestCode = requestCode;
    }

    /** Whether this phone has the Google Play services the authorization needs. */
    static boolean available(Context context) {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS;
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(activity);
    }

    /**
     * Asks for a token. With an account, a renewal for it that never shows anything: if Google
     * needs the user again, it is refused. Without one, a fresh sign-in, which shows Google's sheet
     * when it needs to. {@code forget}, the token the page had before, is dropped from Play
     * services' cache first, so it is not handed back.
     */
    void authorize(String account, String forget, Answer answer) {
        if (waiting != null) {
            waiting.closed();
            waiting = null;
        }
        Task<Void> cleared = forget == null ? Tasks.forResult(null) : clear(forget);
        AuthorizationRequest.Builder request = AuthorizationRequest.builder().setRequestedScopes(SCOPES);
        if (account != null) request.setAccount(new Account(account, "com.google"));
        // Asked whether or not clearing worked: a token that stays cached runs out by itself.
        cleared.continueWithTask(done -> client().authorize(request.build()))
                .addOnSuccessListener(activity, result -> {
                    if (!result.hasResolution()) {
                        give(result, answer);
                        return;
                    }
                    if (account != null) {
                        answer.refused("Google needs you to sign in again");
                        return;
                    }
                    PendingIntent intent = result.getPendingIntent();
                    if (intent == null) {
                        answer.failed("Google asked for a step it gave no screen for");
                        return;
                    }
                    waiting = answer;
                    try {
                        activity.startIntentSenderForResult(intent.getIntentSender(), requestCode, null, 0, 0, 0);
                    } catch (IntentSender.SendIntentException e) {
                        waiting = null;
                        answer.failed(describe(e));
                    }
                })
                .addOnFailureListener(activity, e -> answer.failed(describe(e)));
    }

    /** The answer from Google's sheet, from {@link Activity#onActivityResult}. */
    void onSheetResult(int resultCode, Intent data) {
        Answer answer = waiting;
        waiting = null;
        if (answer == null) return;
        if (resultCode != Activity.RESULT_OK) {
            answer.closed();
            return;
        }
        try {
            give(client().getAuthorizationResultFromIntent(data), answer);
        } catch (ApiException e) {
            answer.failed(describe(e));
        }
    }

    /**
     * Signing out forgets the account: the app's access is revoked, which also drops its cached
     * tokens, so the next fresh sign-in offers the account chooser and Google's consent again.
     */
    void signOut(String account, String token) {
        if (account != null) {
            client().revokeAccess(RevokeAccessRequest.builder()
                            .setAccount(new Account(account, "com.google"))
                            .setScopes(SCOPES)
                            .build())
                    // The page has already signed out. What is left undone is said, so a later
                    // sign-in that skips the chooser is not a surprise.
                    .addOnFailureListener(activity, e -> Toast.makeText(activity,
                            "Signed out, but couldn't reach Google: it may sign in to the same account next time",
                            Toast.LENGTH_LONG).show());
        } else if (token != null) {
            clear(token);
        }
    }

    private Task<Void> clear(String token) {
        return client().clearToken(ClearTokenRequest.builder().setToken(token).build());
    }

    private static void give(AuthorizationResult result, Answer answer) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty()) answer.failed("Google gave no token");
        else answer.granted(token);
    }

    static String describe(Exception e) {
        String message = e.getMessage();
        return message == null || message.isEmpty() ? e.getClass().getSimpleName() : message;
    }
}
