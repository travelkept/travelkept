package io.github.travelkept;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * The whole app: the live site, full screen. What the page cannot do on Android itself it asks
 * through {@link AppBridge}. Everything else is the web app's own (spec/platform.md, "The Android app").
 */
public class MainActivity extends Activity {
    private static final int REQUEST_PHOTOS = 1;
    private static final int REQUEST_FILE = 2;
    private static final int REQUEST_SIGN_IN = 3;
    private static final String PREFS = "travelkept";
    private static final String ASKED_FOR_PHOTOS = "askedForPhotos";
    /** The kinds of link handed to Android: web links, geo: links to a point, and Amap's own links. */
    private static final List<String> OUTSIDE_SCHEMES = Arrays.asList("http", "https", "geo", "androidamap");

    private WebView webView;
    private AppBridge bridge;
    private GoogleSignIn signIn;
    private ValueCallback<Uri[]> pendingChooser;
    private boolean loaded;

    private Uri site;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        site = Uri.parse(BuildConfig.SITE_URL);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isOnSite(url)) return false;
                openOutside(url);
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return chooseFiles(callback, params);
            }
        });

        // Only the site's own pages may talk to the app: the origin's rule, nothing broader.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            signIn = new GoogleSignIn(this, REQUEST_SIGN_IN);
            bridge = new AppBridge(this, signIn);
            WebViewCompat.addWebMessageListener(
                    webView, "TravelKeptAndroid", Collections.singleton(origin(site)), bridge);
        }

        // The app is drawn edge to edge on recent Android, so the page is kept clear of the bars.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33) {
            OnBackInvokedCallback back = this::goBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, back);
        }

        // The page asks the app about photo access as it starts, so on first open it starts only
        // after the user has answered, and the answer it hears is the real one.
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (prefs.getBoolean(ASKED_FOR_PHOTOS, false)) {
            load();
        } else {
            prefs.edit().putBoolean(ASKED_FOR_PHOTOS, true).apply();
            requestPermissions(PhotoAccess.toRequest(), REQUEST_PHOTOS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_PHOTOS) load();
    }

    private void load() {
        if (loaded) return;
        loaded = true;
        webView.loadUrl(site.toString());
    }

    @Override
    public void onBackPressed() {
        // Android 13 and later send back to the callback registered in onCreate instead.
        goBack();
    }

    private void goBack() {
        if (webView.canGoBack()) webView.goBack();
        else finish();
    }

    @Override
    protected void onDestroy() {
        if (pendingChooser != null) {
            pendingChooser.onReceiveValue(null);
            pendingChooser = null;
        }
        if (bridge != null) bridge.close();
        webView.destroy();
        super.onDestroy();
    }

    /** The site's own pages: the same origin, and under the site's path. */
    private boolean isOnSite(Uri url) {
        if (!origin(url).equals(origin(site))) return false;
        String sitePath = site.getPath() == null || site.getPath().isEmpty() ? "/" : site.getPath();
        String path = url.getPath() == null || url.getPath().isEmpty() ? "/" : url.getPath();
        return path.startsWith(sitePath);
    }

    private static String origin(Uri url) {
        return url.getScheme() + "://" + url.getAuthority();
    }

    /**
     * Hands a link to whatever app opens it: a web link usually to the browser, a geo: link to the
     * map apps on the phone, an Amap link to the Amap app ("Open in maps"). On a phone without Amap,
     * an Amap link's point goes to the map apps as a geo: link. A link of any other kind does nothing.
     */
    private void openOutside(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        if (!OUTSIDE_SCHEMES.contains(scheme)) return;
        if (view(url)) return;
        if (scheme.equals("androidamap")) {
            String geo = MapLinks.geoFallback(url.getHost(), url.getQueryParameter("lat"), url.getQueryParameter("lon"));
            if (geo != null) view(Uri.parse(geo));
        }
    }

    /** Opens a link in the app Android picks for it; false when no app on the phone opens it. */
    private boolean view(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url));
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        }
    }

    /**
     * Opens the system's file chooser for the page's file input. Photos are chosen as the page asks
     * ("image/*"), which keeps their locations once the app may read them. A ".zip" in the page's
     * accept list becomes the types phones report for zip files, since many report none useful.
     */
    private boolean chooseFiles(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (pendingChooser != null) pendingChooser.onReceiveValue(null);
        pendingChooser = callback;

        Intent intent = params.createIntent();
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        List<String> types = mimeTypes(params.getAcceptTypes());
        if (types.size() == 1) {
            intent.setType(types.get(0));
        } else {
            intent.setType("*/*");
            if (!types.isEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
        }
        try {
            startActivityForResult(intent, REQUEST_FILE);
        } catch (ActivityNotFoundException e) {
            pendingChooser = null;
            callback.onReceiveValue(null);
        }
        return true;
    }

    private static List<String> mimeTypes(String[] accept) {
        List<String> types = new ArrayList<>();
        for (String entry : accept) {
            String type = entry.trim();
            if (type.isEmpty()) continue;
            if (type.equals(".zip") || type.equals("application/zip")) {
                for (String zip : new String[] {"application/zip", "application/x-zip-compressed", "application/octet-stream"}) {
                    if (!types.contains(zip)) types.add(zip);
                }
            } else if (!types.contains(type)) {
                types.add(type);
            }
        }
        return types;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_SIGN_IN) {
            if (signIn != null) signIn.onSheetResult(resultCode, data);
            return;
        }
        if (requestCode != REQUEST_FILE || pendingChooser == null) return;
        ValueCallback<Uri[]> callback = pendingChooser;
        pendingChooser = null;
        callback.onReceiveValue(chosen(resultCode, data));
    }

    /** The files the user chose, or null when they backed out, which the page must be told too. */
    private static Uri[] chosen(int resultCode, Intent data) {
        if (resultCode != RESULT_OK || data == null) return null;
        ClipData clip = data.getClipData();
        if (clip != null) {
            Uri[] uris = new Uri[clip.getItemCount()];
            for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
            return uris;
        }
        Uri one = data.getData();
        return one == null ? null : new Uri[] {one};
    }
}
