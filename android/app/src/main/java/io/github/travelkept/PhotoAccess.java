package io.github.travelkept;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;

/** What the user has allowed the app to read of their photos, and what to ask on first open. */
final class PhotoAccess {
    private PhotoAccess() {}

    /**
     * "granted" when photos come with their locations, "limited" when only some access is given
     * (selected photos only, or photos without locations), and "refused" when none is. Read afresh at
     * each request, since the user can change it in settings at any time.
     */
    static String state(Context context) {
        boolean location = granted(context, Manifest.permission.ACCESS_MEDIA_LOCATION);
        boolean images = Build.VERSION.SDK_INT >= 33
                ? granted(context, Manifest.permission.READ_MEDIA_IMAGES)
                : granted(context, Manifest.permission.READ_EXTERNAL_STORAGE);
        if (images && location) return "granted";
        boolean selected = Build.VERSION.SDK_INT >= 34
                && granted(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED);
        return images || selected ? "limited" : "refused";
    }

    /** The permissions to ask for on first open, for this version of Android. */
    static String[] toRequest() {
        if (Build.VERSION.SDK_INT >= 34) {
            return new String[] {
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
                    Manifest.permission.ACCESS_MEDIA_LOCATION,
            };
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return new String[] {Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.ACCESS_MEDIA_LOCATION};
        }
        return new String[] {Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.ACCESS_MEDIA_LOCATION};
    }

    private static boolean granted(Context context, String permission) {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }
}
