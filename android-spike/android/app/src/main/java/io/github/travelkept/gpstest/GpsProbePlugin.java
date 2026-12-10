package io.github.travelkept.gpstest;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import androidx.exifinterface.media.ExifInterface;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

/**
 * Throwaway probe: can an app read GPS from photos the user picks? Each method returns
 * { android, photos: [{ name, lat?, lng?, error?, note?, uri }] }.
 */
@CapacitorPlugin(
    name = "GpsProbe",
    permissions = {
        @Permission(alias = "images", strings = { Manifest.permission.READ_MEDIA_IMAGES }),
        @Permission(alias = "selected", strings = { Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED }),
        @Permission(alias = "mediaLocation", strings = { Manifest.permission.ACCESS_MEDIA_LOCATION }),
        @Permission(alias = "legacyStorage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class GpsProbePlugin extends Plugin {

    private static final int MAX_PHOTOS = 30;

    // ---- device and permissions ----

    @PluginMethod
    public void info(PluginCall call) {
        call.resolve(deviceInfo());
    }

    @PluginMethod
    public void requestMediaPermissions(PluginCall call) {
        List<String> aliases = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            aliases.add("images");
            if (Build.VERSION.SDK_INT >= 34) aliases.add("selected");
        } else {
            aliases.add("legacyStorage");
        }
        aliases.add("mediaLocation");
        requestPermissionForAliases(aliases.toArray(new String[0]), call, "permissionsAnswered");
    }

    @PermissionCallback
    private void permissionsAnswered(PluginCall call) {
        call.resolve(deviceInfo());
    }

    private JSObject deviceInfo() {
        JSObject info = new JSObject();
        info.put("release", Build.VERSION.RELEASE);
        info.put("sdkInt", Build.VERSION.SDK_INT);
        info.put("device", Build.MANUFACTURER + " " + Build.MODEL);
        info.put("photoPickerAvailable", ActivityResultContracts.PickVisualMedia.isPhotoPickerAvailable(getContext()));
        JSObject perms = new JSObject();
        perms.put("READ_MEDIA_IMAGES", granted(Manifest.permission.READ_MEDIA_IMAGES));
        perms.put("READ_MEDIA_VISUAL_USER_SELECTED", granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED));
        perms.put("ACCESS_MEDIA_LOCATION", granted(Manifest.permission.ACCESS_MEDIA_LOCATION));
        perms.put("READ_EXTERNAL_STORAGE", granted(Manifest.permission.READ_EXTERNAL_STORAGE));
        info.put("permissions", perms);
        return info;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    // ---- 2. Android photo picker ----

    @PluginMethod
    public void pickWithPhotoPicker(PluginCall call) {
        PickVisualMediaRequest request = new PickVisualMediaRequest.Builder()
            .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly.INSTANCE)
            .build();
        Intent intent = new ActivityResultContracts.PickMultipleVisualMedia(MAX_PHOTOS).createIntent(getContext(), request);
        startActivityForResult(call, intent, "photoPickerResult");
    }

    @ActivityCallback
    private void photoPickerResult(PluginCall call, ActivityResult result) {
        List<Uri> uris = new ActivityResultContracts.PickMultipleVisualMedia(MAX_PHOTOS).parseResult(
            result.getResultCode(),
            result.getData()
        );
        // The picker's own URIs, read as handed over. Also tried with setRequireOriginal, since the
        // picker documents that location is redacted unless the app holds ACCESS_MEDIA_LOCATION.
        readInBackground(call, uris, false);
    }

    // ---- 3. Documents picker, then MediaStore original ----

    @PluginMethod
    public void pickWithDocuments(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, intent, "documentsResult");
    }

    @ActivityCallback
    private void documentsResult(PluginCall call, ActivityResult result) {
        readInBackground(call, urisFrom(result), true);
    }

    @PluginMethod
    public void latestFromMediaStore(PluginCall call) {
        new Thread(() -> {
            List<Uri> uris = new ArrayList<>();
            Uri collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            String[] projection = { MediaStore.Images.Media._ID };
            try (
                Cursor c = getContext()
                    .getContentResolver()
                    .query(collection, projection, null, null, MediaStore.Images.Media.DATE_ADDED + " DESC")
            ) {
                if (c != null) {
                    while (c.moveToNext() && uris.size() < MAX_PHOTOS) {
                        uris.add(ContentUris.withAppendedId(collection, c.getLong(0)));
                    }
                }
            } catch (Exception e) {
                call.reject("MediaStore query failed: " + e);
                return;
            }
            call.resolve(readAll(uris, true));
        }).start();
    }

    // ---- reading ----

    private List<Uri> urisFrom(ActivityResult result) {
        List<Uri> uris = new ArrayList<>();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) return uris;
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        return uris;
    }

    private void readInBackground(PluginCall call, List<Uri> uris, boolean viaMediaStoreOriginal) {
        new Thread(() -> call.resolve(readAll(uris, viaMediaStoreOriginal))).start();
    }

    private JSObject readAll(List<Uri> uris, boolean viaMediaStoreOriginal) {
        JSArray photos = new JSArray();
        for (Uri uri : uris) {
            photos.put(viaMediaStoreOriginal ? readOriginal(uri) : readPickerPhoto(uri));
        }
        JSObject out = new JSObject();
        out.put("android", deviceInfo());
        out.put("photos", photos);
        return out;
    }

    /** Photo picker: read the URI as handed over, then once more asking for the original. */
    private JSObject readPickerPhoto(Uri uri) {
        JSObject photo = readExif(uri, uri, "as handed over by the photo picker");
        if (!photo.has("lat")) {
            JSObject again = readExif(uri, requireOriginal(uri), "picker URI with setRequireOriginal");
            if (again.has("lat")) return again;
            photo.put("note", join(photo.getString("note"), "with setRequireOriginal: " + describe(again)));
        }
        return photo;
    }

    /** Documents picker or MediaStore query: convert to a MediaStore URI, ask for the original. */
    private JSObject readOriginal(Uri picked) {
        Uri media = picked;
        String how;
        if (!MediaStore.AUTHORITY.equals(picked.getAuthority())) {
            try {
                media = MediaStore.getMediaUri(getContext(), picked);
            } catch (Exception e) {
                media = null;
            }
        }
        if (media == null) {
            JSObject photo = readExif(picked, picked, "document URI (no MediaStore URI for it)");
            return photo;
        }
        how = "MediaStore URI with setRequireOriginal";
        JSObject photo = readExif(picked, requireOriginal(media), how);
        if (!photo.has("lat")) {
            JSObject plain = readExif(picked, picked, "picked URI as is");
            if (plain.has("lat")) return plain;
            photo.put("note", join(photo.getString("note"), "as picked: " + describe(plain)));
        }
        return photo;
    }

    private Uri requireOriginal(Uri uri) {
        try {
            return MediaStore.setRequireOriginal(uri);
        } catch (Exception e) {
            return uri;
        }
    }

    private JSObject readExif(Uri nameFrom, Uri readFrom, String how) {
        JSObject photo = new JSObject();
        photo.put("name", displayName(nameFrom));
        photo.put("uri", readFrom.toString());
        photo.put("how", how);
        ContentResolver resolver = getContext().getContentResolver();
        try (ParcelFileDescriptor fd = resolver.openFileDescriptor(readFrom, "r")) {
            if (fd == null) {
                photo.put("error", "could not open");
                return photo;
            }
            ExifInterface exif = new ExifInterface(fd.getFileDescriptor());
            double[] latLng = exif.getLatLong();
            String rawLat = exif.getAttribute(ExifInterface.TAG_GPS_LATITUDE);
            if (latLng != null && !(latLng[0] == 0 && latLng[1] == 0)) {
                photo.put("lat", latLng[0]);
                photo.put("lng", latLng[1]);
            } else if (rawLat != null) {
                photo.put("note", "GPS fields present but zeroed or unreadable (raw " + rawLat + ")");
            } else {
                photo.put("note", "no GPS fields");
            }
        } catch (Exception e) {
            photo.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
        }
        return photo;
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (Exception ignored) {
            // Fall back to the URI's last segment.
        }
        return uri.getLastPathSegment();
    }

    private static String describe(JSObject photo) {
        if (photo.has("error")) return photo.getString("error");
        return photo.has("note") ? photo.getString("note") : "no GPS";
    }

    private static String join(String a, String b) {
        return a == null ? b : a + "; " + b;
    }
}
