package io.github.travelkept;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

// spec/platform.md, "The Android app": on a phone without Amap, an Amap link opens its point as a
// geo: link, read from its lat and lon. The page sends Amap's list of places around a point
// (arroundpoi); a pin at a point (viewMap) is read the same way.
public class MapLinksTest {
    @Test
    public void givesThePointOfAmapsListAroundItAsAGeoLink() {
        assertEquals("geo:31.208030,121.464170?q=31.208030,121.464170", MapLinks.geoFallback("arroundpoi", "31.208030", "121.464170"));
    }

    @Test
    public void givesThePointOfAmapsPinAsAGeoLink() {
        assertEquals("geo:31.208030,121.464170?q=31.208030,121.464170", MapLinks.geoFallback("viewMap", "31.208030", "121.464170"));
    }

    @Test
    public void givesNothingForAnotherAmapAction() {
        assertNull(MapLinks.geoFallback("navi", "31.208030", "121.464170"));
        assertNull(MapLinks.geoFallback(null, "31.208030", "121.464170"));
    }

    @Test
    public void keepsTheSignOfSouthernAndWesternPoints() {
        assertEquals("geo:-33.448900,-70.669300?q=-33.448900,-70.669300", MapLinks.geoFallback("arroundpoi", "-33.448900", "-70.669300"));
    }

    @Test
    public void givesNothingForALinkWithoutAPoint() {
        assertNull(MapLinks.geoFallback("arroundpoi", null, "121.464170"));
        assertNull(MapLinks.geoFallback("arroundpoi", "31.208030", null));
        assertNull(MapLinks.geoFallback("arroundpoi", "", ""));
    }

    @Test
    public void givesNothingForWhatIsNotACoordinate() {
        assertNull(MapLinks.geoFallback("arroundpoi", "31.2,121.4", "121.4"));
        assertNull(MapLinks.geoFallback("arroundpoi", "NaN", "121.4"));
        assertNull(MapLinks.geoFallback("arroundpoi", "1e2", "121.4"));
        assertNull(MapLinks.geoFallback("arroundpoi", "31.2?q=x", "121.4"));
        assertNull(MapLinks.geoFallback("arroundpoi", " 31.2", "121.4"));
    }

    @Test
    public void givesNothingForAPointNotOnEarth() {
        assertNull(MapLinks.geoFallback("arroundpoi", "91.0", "121.4"));
        assertNull(MapLinks.geoFallback("arroundpoi", "31.2", "180.5"));
    }
}
