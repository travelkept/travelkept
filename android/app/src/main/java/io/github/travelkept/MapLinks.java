package io.github.travelkept;

import java.util.regex.Pattern;

/**
 * The links "Open in maps" hands to Android (spec/platform.md, "The Android app"), apart from the
 * Android classes that carry them, so they can be checked without a phone.
 */
final class MapLinks {
    /** A coordinate as the page writes it: digits, an optional point and sign, nothing else. */
    private static final Pattern NUMBER = Pattern.compile("-?\\d{1,3}(\\.\\d{1,10})?");

    private MapLinks() {}

    /**
     * The geo: link for the point of an Amap link, for a phone without Amap: its list of places
     * around a point (androidamap://arroundpoi?…&lat=…&lon=…), which "Open in maps" sends, or a pin
     * at a point (androidamap://viewMap?…). Null for another Amap action, or a link with no point
     * on Earth.
     */
    static String geoFallback(String action, String lat, String lon) {
        if (!"arroundpoi".equals(action) && !"viewMap".equals(action)) return null;
        if (lat == null || lon == null || !NUMBER.matcher(lat).matches() || !NUMBER.matcher(lon).matches()) return null;
        if (Math.abs(Double.parseDouble(lat)) > 90 || Math.abs(Double.parseDouble(lon)) > 180) return null;
        return "geo:" + lat + "," + lon + "?q=" + lat + "," + lon;
    }
}
