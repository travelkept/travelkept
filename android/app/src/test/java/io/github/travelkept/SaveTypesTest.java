package io.github.travelkept;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

// spec/platform.md, "The Android app", "Saving a file to Downloads": a file is saved under its own
// name with a type that matches it, so Android adds no extension of its own.
public class SaveTypesTest {
    @Test
    public void usesTheTypeThePageSent() {
        assertEquals("image/jpeg", SaveTypes.of("202612 大陸行 2026-12-12.jpg", "image/jpeg"));
        assertEquals("image/png", SaveTypes.of("trip.png", "image/png"));
        assertEquals("application/zip", SaveTypes.of("Kyoto weekend 2026-10-22.zip", "application/zip"));
    }

    @Test
    public void readsASentTypeWhateverItsCaseOrParameters() {
        assertEquals("image/jpeg", SaveTypes.of("a.jpg", " IMAGE/JPEG; q=1 "));
    }

    @Test
    public void takesTheTypeFromTheNameWhenAnOlderPageSendsNone() {
        assertEquals("image/jpeg", SaveTypes.of("202612 大陸行 2026-12-12.jpg", null));
        assertEquals("image/jpeg", SaveTypes.of("a.JPEG", ""));
        assertEquals("image/png", SaveTypes.of("a.png", null));
        assertEquals("application/zip", SaveTypes.of("Kyoto weekend 2026-10-22.zip", null));
    }

    @Test
    public void takesTheTypeFromTheNameWhenTheSentOneIsNotAllowed() {
        assertEquals("image/jpeg", SaveTypes.of("a.jpg", "text/html"));
        assertEquals("application/octet-stream", SaveTypes.of("a.html", "text/html"));
    }

    @Test
    public void savesImagesToAnAlbumInPictures() {
        assertEquals("Pictures/TravelKept", SaveTypes.folder(SaveTypes.of("202612 大陸行 2026-12-12.jpg", "image/jpeg")));
        assertEquals("Pictures/TravelKept", SaveTypes.folder(SaveTypes.of("a.png", null)));
        assertEquals("Saved to Pictures/TravelKept", SaveTypes.savedNotice("image/jpeg"));
    }

    @Test
    public void savesTripFilesAndAnythingElseToDownloads() {
        assertEquals("Download", SaveTypes.folder(SaveTypes.of("Kyoto weekend 2026-10-22.zip", "application/zip")));
        assertEquals("Download", SaveTypes.folder(SaveTypes.of("notes.txt", null)));
        assertEquals("Saved to Downloads", SaveTypes.savedNotice("application/zip"));
        assertEquals("Saved to Downloads", SaveTypes.savedNotice("application/octet-stream"));
    }

    @Test
    public void givesAnUnknownFileAPlainType() {
        assertEquals("application/octet-stream", SaveTypes.of("notes.txt", null));
        assertEquals("application/octet-stream", SaveTypes.of("TravelKept", null));
        assertEquals("application/octet-stream", SaveTypes.of(null, null));
    }
}
