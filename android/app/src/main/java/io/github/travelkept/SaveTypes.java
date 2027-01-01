package io.github.travelkept;

import java.util.Locale;

/**
 * The type a saved file is given in Downloads (spec/platform.md, "The Android app"). Android adds
 * the extension of the type it is given to a name that lacks it, so the type must match the name:
 * a JPEG saved as application/zip became "name.jpg.zip". Only the types the page saves are named;
 * anything else is application/octet-stream, which Android leaves the name alone for.
 */
final class SaveTypes {
    static final String JPEG = "image/jpeg";
    static final String PNG = "image/png";
    static final String ZIP = "application/zip";
    static final String OTHER = "application/octet-stream";

    private SaveTypes() {}

    /**
     * The type for a file: the one the page sent if it is one we know, otherwise the one its
     * name's extension says, since a page older than this app sends none.
     */
    static String of(String name, String sent) {
        if (sent != null) {
            String type = sent.trim().toLowerCase(Locale.ROOT);
            int parameters = type.indexOf(';');
            if (parameters >= 0) type = type.substring(0, parameters).trim();
            if (type.equals(JPEG) || type.equals(PNG) || type.equals(ZIP)) return type;
        }
        return fromName(name);
    }

    private static String fromName(String name) {
        if (name == null) return OTHER;
        int dot = name.lastIndexOf('.');
        if (dot < 0) return OTHER;
        switch (name.substring(dot + 1).toLowerCase(Locale.ROOT)) {
            case "jpg":
            case "jpeg":
                return JPEG;
            case "png":
                return PNG;
            case "zip":
                return ZIP;
            default:
                return OTHER;
        }
    }
}
