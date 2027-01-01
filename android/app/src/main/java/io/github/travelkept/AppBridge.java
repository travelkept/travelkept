package io.github.travelkept;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The page's one way to reach the app, the object `TravelKeptAndroid`. Every message is JSON text,
 * except file bytes, which are ArrayBuffers where the WebView takes them.
 *
 * The page says {"type":"hello"} and is told {"type":"photo-access","state":...,"arrayBuffers":...}.
 * To save a file it sends save-start (name, size, and mime, the file's type, which a page older
 * than this app leaves out, so SaveTypes reads it from the name), the bytes in chunks (an
 * ArrayBuffer each, or {"type":"save-chunk","base64":...}), then save-end, and is told save-done or
 * {"type":"save-failed","message":...}. If the page fails while sending it says
 * {"type":"save-abort"} instead of save-end, and the partial file is deleted.
 *
 * Every hello is answered with the access as it is then, since the user can change it in settings
 * at any time. The page asks again at each import. The hello's answer also says, as "signIn",
 * whether this phone can sign in to Google (it has Google Play services).
 *
 * To sign in the page says {"type":"sign-in","account":...,"forget":...}: "account" is the email
 * for a renewal with nothing shown, or null for a fresh sign-in, and "forget" the token it had
 * before, or null. It is told, in order, {"type":"sign-in-granted","token":...},
 * {"type":"sign-in-refused","reason":...}, {"type":"sign-in-closed"} or
 * {"type":"sign-in-failed","message":...}. {"type":"sign-out","account":...,"token":...} revokes the
 * app's access for the account, with no answer. The token is never stored.
 */
final class AppBridge implements WebViewCompat.WebMessageListener {
    private final Context context;
    private final GoogleSignIn signIn;
    private final Handler main = new Handler(Looper.getMainLooper());
    // One thread, so chunks are written in the order they arrived and the page is never stalled by disk.
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    // The file being written. Only the io thread touches it.
    private Session session;

    private static final class Session {
        Uri uri;
        OutputStream out;
        long size;
        long written;
        String type;
        String failure;
    }

    AppBridge(Context context, GoogleSignIn signIn) {
        this.context = context.getApplicationContext();
        this.signIn = signIn;
    }

    @Override
    public void onPostMessage(
            @NonNull WebView view,
            @NonNull WebMessageCompat message,
            @NonNull Uri sourceOrigin,
            boolean isMainFrame,
            @NonNull JavaScriptReplyProxy reply) {
        if (!isMainFrame) return;
        if (message.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            final byte[] bytes = message.getArrayBuffer();
            io.execute(() -> write(bytes));
            return;
        }
        String text = message.getData();
        if (text == null) return;
        final JSONObject json;
        try {
            json = new JSONObject(text);
        } catch (JSONException e) {
            // Not a message of ours, so there is nobody to tell.
            return;
        }
        switch (json.optString("type")) {
            case "hello":
                answerHello(reply);
                break;
            case "sign-in":
                signIn(nullable(json, "account"), nullable(json, "forget"), reply);
                break;
            case "sign-out":
                if (GoogleSignIn.available(context)) signIn.signOut(nullable(json, "account"), nullable(json, "token"));
                break;
            case "save-start": {
                final String name = json.optString("name", "TravelKept.zip");
                final long size = json.optLong("size", -1);
                final String type = SaveTypes.of(name, nullable(json, "mime"));
                io.execute(() -> start(name, size, type));
                break;
            }
            case "save-chunk": {
                final String base64 = json.optString("base64");
                io.execute(() -> {
                    try {
                        write(Base64.decode(base64, Base64.DEFAULT));
                    } catch (IllegalArgumentException e) {
                        fail(e);
                    }
                });
                break;
            }
            case "save-end":
                io.execute(() -> end(reply));
                break;
            case "save-abort":
                // The page failed while sending, so it has already given up and needs no answer.
                io.execute(this::abandon);
                break;
            default:
                break;
        }
    }

    void close() {
        io.execute(this::abandon);
        io.shutdown();
    }

    private void answerHello(JavaScriptReplyProxy reply) {
        try {
            reply.postMessage(new JSONObject()
                    .put("type", "photo-access")
                    .put("state", PhotoAccess.state(context))
                    .put("arrayBuffers", WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER))
                    .put("signIn", GoogleSignIn.available(context))
                    .toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void signIn(String account, String forget, JavaScriptReplyProxy reply) {
        if (!GoogleSignIn.available(context)) {
            answer(reply, "sign-in-failed", "message", "This phone has no Google Play services");
            return;
        }
        signIn.authorize(account, forget, new GoogleSignIn.Answer() {
            @Override
            public void granted(String token) {
                answer(reply, "sign-in-granted", "token", token);
            }

            @Override
            public void refused(String reason) {
                answer(reply, "sign-in-refused", "reason", reason);
            }

            @Override
            public void closed() {
                answer(reply, "sign-in-closed", null, null);
            }

            @Override
            public void failed(String message) {
                answer(reply, "sign-in-failed", "message", message);
            }
        });
    }

    /** A string field, or null when it is missing or JSON's null. */
    private static String nullable(JSONObject json, String key) {
        return json.isNull(key) ? null : json.optString(key, null);
    }

    private void start(String name, long size, String type) {
        abandon();
        Session s = new Session();
        s.size = size;
        s.type = type;
        session = s;
        ContentResolver resolver = context.getContentResolver();
        try {
            ContentValues values = new ContentValues();
            // A name with a slash would put the file in a folder of its own.
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name.replace('/', '_'));
            // A type that does not match the name makes Android add its own extension to the name.
            values.put(MediaStore.MediaColumns.MIME_TYPE, type);
            // An image goes with the phone's pictures, so the gallery shows it as an album. Saving
            // the app's own files needs no permission from Android 10, the oldest the app runs on.
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, SaveTypes.folder(type));
            // Hidden from other apps until it is whole.
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri collection = SaveTypes.isImage(type)
                    ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            s.uri = resolver.insert(collection, values);
            if (s.uri == null) throw new IOException("Android would not make a file in " + SaveTypes.folder(type));
            s.out = resolver.openOutputStream(s.uri);
            if (s.out == null) throw new IOException("Android would not open the file in " + SaveTypes.folder(type));
        } catch (IOException | RuntimeException e) {
            s.failure = describe(e);
        }
    }

    private void write(byte[] bytes) {
        Session s = session;
        if (s == null || s.failure != null) return;
        try {
            s.out.write(bytes);
            s.written += bytes.length;
        } catch (IOException | RuntimeException e) {
            s.failure = describe(e);
        }
    }

    private void fail(Exception e) {
        if (session != null && session.failure == null) session.failure = describe(e);
    }

    /** Finishes the file and tells the page, deleting what was written if it could not be kept whole. */
    private void end(JavaScriptReplyProxy reply) {
        Session s = session;
        session = null;
        if (s == null) {
            answer(reply, "save-failed", "message", "No file was started");
            return;
        }
        ContentResolver resolver = context.getContentResolver();
        if (s.failure == null) {
            try {
                s.out.close();
                if (s.written != s.size) {
                    throw new IOException("The file came through incomplete");
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(s.uri, done, null, null);
            } catch (IOException | RuntimeException e) {
                s.failure = describe(e);
            }
        }
        if (s.failure != null) {
            discard(s);
            answer(reply, "save-failed", "message", s.failure);
            return;
        }
        final String notice = SaveTypes.savedNotice(s.type);
        main.post(() -> Toast.makeText(context, notice, Toast.LENGTH_SHORT).show());
        answer(reply, "save-done", null, null);
    }

    /** Throws away a file that was started and never finished. */
    private void abandon() {
        Session s = session;
        session = null;
        if (s != null) discard(s);
    }

    private void discard(Session s) {
        try {
            if (s.out != null) s.out.close();
        } catch (IOException e) {
            // Being thrown away anyway.
        }
        if (s.uri != null) {
            try {
                context.getContentResolver().delete(s.uri, null, null);
            } catch (RuntimeException e) {
                // Nothing more can be done about a partial file the system will not delete.
            }
        }
    }

    private void answer(JavaScriptReplyProxy reply, String type, String key, String value) {
        final String text;
        try {
            JSONObject json = new JSONObject().put("type", type);
            if (key != null) json.put(key, value);
            text = json.toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        main.post(() -> reply.postMessage(text));
    }

    private static String describe(Exception e) {
        return GoogleSignIn.describe(e);
    }
}
