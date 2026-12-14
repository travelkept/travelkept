import { describe, expect, it } from "vitest";
import { readLocationHistory } from "./index";

// Reading a location history file: spec/features/location-history.md, "Files read" (what each
// kind of file gives; anything else in the file is ignored) and "Times" (a GPX time written
// without a zone is UTC). A file that is not a location history in a shape the app reads is an
// error with a plain message (spec/features/location-history.md, "The result").
//
// Signature, exported from src/providers/index.ts (the file is src/providers/location-history.ts):
//
//   readLocationHistory(text: string): LocationHistory
//     // LocationHistory from src/domain: { stays: { start, end, lat, lng }[], points: { instant, lat, lng }[] },
//     // instants in epoch milliseconds. Throws an Error with a plain message otherwise.
//
// Every file here is synthetic and written by hand from the formats' public descriptions; the
// coordinates are made up. Results are compared as sets: the order the reader lists them in is
// its own (the domain sorts them, src/domain/location-history.test.ts).

const utc = (iso: string) => Date.parse(iso);
const byTime = <T extends { instant?: number; start?: number }>(xs: T[]) => [...xs].sort((a, b) => (a.instant ?? a.start ?? 0) - (b.instant ?? b.start ?? 0));
const read = (text: string) => {
  const h = readLocationHistory(text);
  return { stays: byTime(h.stays), points: byTime(h.points) };
};

describe("GPX", () => {
  const gpx11 = (body: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata><name>Test walk</name><time>2026-10-01T00:00:00Z</time></metadata>
${body}
</gpx>`;

  it("reads every track point with a time as a recorded position", () => {
    const text = gpx11(`
  <trk><name>Walk</name>
    <trkseg>
      <trkpt lat="35.0101" lon="135.7601"><ele>45.2</ele><time>2026-10-01T03:00:00Z</time></trkpt>
      <trkpt lat="35.0102" lon="135.7602"><ele>46.0</ele><time>2026-10-01T03:00:30Z</time></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="35.0201" lon="135.7701"><time>2026-10-01T04:00:00.500Z</time></trkpt>
    </trkseg>
  </trk>`);
    expect(read(text)).toEqual({
      stays: [],
      points: [
        { instant: utc("2026-10-01T03:00:00Z"), lat: 35.0101, lng: 135.7601 },
        { instant: utc("2026-10-01T03:00:30Z"), lat: 35.0102, lng: 135.7602 },
        { instant: utc("2026-10-01T04:00:00.500Z"), lat: 35.0201, lng: 135.7701 },
      ],
    });
  });

  it("reads route points and waypoints with a time too", () => {
    const text = gpx11(`
  <wpt lat="35.1" lon="135.8"><time>2026-10-01T02:00:00Z</time><name>Start</name></wpt>
  <rte><rtept lat="35.2" lon="135.9"><time>2026-10-01T02:30:00Z</time></rtept></rte>`);
    expect(read(text).points).toEqual([
      { instant: utc("2026-10-01T02:00:00Z"), lat: 35.1, lng: 135.8 },
      { instant: utc("2026-10-01T02:30:00Z"), lat: 35.2, lng: 135.9 },
    ]);
  });

  it("skips points without a time", () => {
    const text = gpx11(`
  <wpt lat="35.3" lon="135.3"><name>Planned stop</name></wpt>
  <trk><trkseg>
    <trkpt lat="35.0" lon="135.0"></trkpt>
    <trkpt lat="35.1" lon="135.1"><time>2026-10-01T03:00:00Z</time></trkpt>
    <trkpt lat="35.2" lon="135.2"/>
  </trkseg></trk>`);
    expect(read(text).points).toEqual([{ instant: utc("2026-10-01T03:00:00Z"), lat: 35.1, lng: 135.1 }]);
  });

  // "Times": a GPX time written without a zone is read as UTC, as the GPX format defines it.
  it("reads a time written without a zone as UTC, and one with an offset as that instant", () => {
    const text = gpx11(`
  <trk><trkseg>
    <trkpt lat="35.0" lon="135.0"><time>2026-10-01T03:00:00</time></trkpt>
    <trkpt lat="35.1" lon="135.1"><time>2026-10-01T13:00:00+09:00</time></trkpt>
  </trkseg></trk>`);
    expect(read(text).points).toEqual([
      { instant: utc("2026-10-01T03:00:00Z"), lat: 35.0, lng: 135.0 },
      { instant: utc("2026-10-01T04:00:00Z"), lat: 35.1, lng: 135.1 },
    ]);
  });

  it("reads GPX 1.0, with attributes in either order and single quotes", () => {
    const text = `<?xml version='1.0'?>
<gpx version='1.0' creator='Old logger' xmlns='http://www.topografix.com/GPX/1/0'>
  <time>2026-10-01T00:00:00Z</time>
  <trk><trkseg>
    <trkpt lon='135.5' lat='34.5'><ele>3</ele><time>2026-10-01T05:00:00Z</time><speed>1.2</speed></trkpt>
  </trkseg></trk>
</gpx>`;
    expect(read(text).points).toEqual([{ instant: utc("2026-10-01T05:00:00Z"), lat: 34.5, lng: 135.5 }]);
  });

  it("reads negative coordinates", () => {
    const text = gpx11(`<trk><trkseg><trkpt lat="-33.86" lon="-70.65"><time>2026-10-01T05:00:00Z</time></trkpt></trkseg></trk>`);
    expect(read(text).points).toEqual([{ instant: utc("2026-10-01T05:00:00Z"), lat: -33.86, lng: -70.65 }]);
  });

  it("refuses a GPX that does not parse", () => {
    expect(() => readLocationHistory(`<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="35" lon="135"><time>2026-10-01T05:00:00Z</ti`)).toThrow(Error);
  });
});

describe("Google Maps Timeline's on-device export (Android)", () => {
  const android = (segments: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ semanticSegments: segments, ...extra });

  it("reads a visit as a stay at its top candidate's point for the segment's time", () => {
    const text = android([
      {
        startTime: "2026-10-01T10:00:00.000+09:00",
        endTime: "2026-10-01T11:30:00.000+09:00",
        startTimeTimezoneUtcOffsetMinutes: 540,
        endTimeTimezoneUtcOffsetMinutes: 540,
        visit: {
          hierarchyLevel: 0,
          probability: 0.9,
          topCandidate: { placeId: "made-up-id", semanticType: "UNKNOWN", probability: 0.8, placeLocation: { latLng: "35.0116°, 135.7681°" } },
        },
      },
    ]);
    expect(read(text)).toEqual({
      stays: [{ start: utc("2026-10-01T01:00:00Z"), end: utc("2026-10-01T02:30:00Z"), lat: 35.0116, lng: 135.7681 }],
      points: [],
    });
  });

  it("reads timeline path points as recorded positions", () => {
    const text = android([
      {
        startTime: "2026-10-01T12:00:00.000+09:00",
        endTime: "2026-10-01T14:00:00.000+09:00",
        timelinePath: [
          { point: "35.001°, 135.701°", time: "2026-10-01T12:05:00.000+09:00" },
          { point: "-35.002°, -135.702°", time: "2026-10-01T12:10:00.000+09:00" },
        ],
      },
    ]);
    expect(read(text)).toEqual({
      stays: [],
      points: [
        { instant: utc("2026-10-01T03:05:00Z"), lat: 35.001, lng: 135.701 },
        { instant: utc("2026-10-01T03:10:00Z"), lat: -35.002, lng: -135.702 },
      ],
    });
  });

  it("reads an activity as positions at its start, at the start time, and its end, at the end time", () => {
    const text = android([
      {
        startTime: "2026-10-01T12:00:00.000+09:00",
        endTime: "2026-10-01T12:40:00.000+09:00",
        activity: {
          start: { latLng: "35.01°, 135.71°" },
          end: { latLng: "35.05°, 135.75°" },
          distanceMeters: 5000,
          topCandidate: { type: "IN_PASSENGER_VEHICLE", probability: 0.9 },
        },
      },
    ]);
    expect(read(text).points).toEqual([
      { instant: utc("2026-10-01T03:00:00Z"), lat: 35.01, lng: 135.71 },
      { instant: utc("2026-10-01T03:40:00Z"), lat: 35.05, lng: 135.75 },
    ]);
  });

  it("reads raw signals with a position as recorded positions, and ignores the others", () => {
    const text = android([], {
      rawSignals: [
        { position: { LatLng: "35.03°, 135.73°", accuracyMeters: 12, altitudeMeters: 50, source: "WIFI", timestamp: "2026-10-01T12:20:00.000+09:00" } },
        { wifiScan: { deliveryTime: "2026-10-01T12:21:00.000+09:00", devicesRecords: [] } },
        { activityRecord: { probableActivities: [], timestamp: "2026-10-01T12:22:00.000+09:00" } },
      ],
      userLocationProfile: { frequentPlaces: [{ placeId: "x", placeLocation: "1.0°, 2.0°", label: "HOME" }] },
    });
    expect(read(text)).toEqual({ stays: [], points: [{ instant: utc("2026-10-01T03:20:00Z"), lat: 35.03, lng: 135.73 }] });
  });

  it("reads every kind of segment of one export together", () => {
    const text = android([
      { startTime: "2026-10-01T09:00:00+09:00", endTime: "2026-10-01T10:00:00+09:00", visit: { topCandidate: { placeLocation: { latLng: "35.1°, 135.1°" } } } },
      { startTime: "2026-10-01T10:00:00+09:00", endTime: "2026-10-01T10:30:00+09:00", activity: { start: { latLng: "35.1°, 135.1°" }, end: { latLng: "35.2°, 135.2°" } } },
      { startTime: "2026-10-01T10:00:00+09:00", endTime: "2026-10-01T12:00:00+09:00", timelinePath: [{ point: "35.15°, 135.15°", time: "2026-10-01T10:15:00+09:00" }] },
    ]);
    const h = read(text);
    expect(h.stays).toHaveLength(1);
    expect(h.points).toHaveLength(3);
  });

});

describe("Google Maps Timeline's export from an iPhone", () => {
  it("reads a visit's top candidate as a stay, an activity's start and end, and path points minutes after the start", () => {
    const text = JSON.stringify([
      {
        startTime: "2026-10-01T10:00:00.000+09:00",
        endTime: "2026-10-01T11:00:00.000+09:00",
        visit: { hierarchyLevel: "0", topCandidate: { probability: "0.9", semanticType: "Unknown", placeID: "made-up", placeLocation: "geo:35.0116,135.7681" }, probability: "0.8" },
      },
      {
        startTime: "2026-10-01T11:00:00.000+09:00",
        endTime: "2026-10-01T11:30:00.000+09:00",
        activity: { start: "geo:35.0116,135.7681", end: "geo:35.0500,135.7500", distanceMeters: "4000", topCandidate: { type: "walking", probability: "0.7" } },
      },
      {
        startTime: "2026-10-01T11:00:00.000+09:00",
        endTime: "2026-10-01T13:00:00.000+09:00",
        timelinePath: [
          { point: "geo:35.0300,135.7600", durationMinutesOffsetFromStartTime: "15" },
          { point: "geo:-35.0400,-135.7550", durationMinutesOffsetFromStartTime: "90" },
        ],
      },
    ]);
    expect(read(text)).toEqual({
      stays: [{ start: utc("2026-10-01T01:00:00Z"), end: utc("2026-10-01T02:00:00Z"), lat: 35.0116, lng: 135.7681 }],
      points: [
        { instant: utc("2026-10-01T02:00:00Z"), lat: 35.0116, lng: 135.7681 },
        { instant: utc("2026-10-01T02:15:00Z"), lat: 35.03, lng: 135.76 },
        { instant: utc("2026-10-01T02:30:00Z"), lat: 35.05, lng: 135.75 },
        { instant: utc("2026-10-01T03:30:00Z"), lat: -35.04, lng: -135.755 },
      ],
    });
  });

  it("reads path offsets written as numbers too", () => {
    const text = JSON.stringify([
      { startTime: "2026-10-01T11:00:00+09:00", endTime: "2026-10-01T12:00:00+09:00", timelinePath: [{ point: "geo:35.03,135.76", durationMinutesOffsetFromStartTime: 30 }] },
    ]);
    expect(read(text).points).toEqual([{ instant: utc("2026-10-01T02:30:00Z"), lat: 35.03, lng: 135.76 }]);
  });
});

describe("Google Takeout's older Location History", () => {
  it("reads locations as recorded positions, from timestamp or timestampMs", () => {
    const text = JSON.stringify({
      locations: [
        { latitudeE7: 350116000, longitudeE7: 1357681000, accuracy: 20, source: "WIFI", timestamp: "2026-10-01T03:00:00.123Z" },
        { latitudeE7: -350200000, longitudeE7: -1357700000, accuracy: 15, timestampMs: String(utc("2026-10-01T03:05:00Z")) },
      ],
    });
    expect(read(text)).toEqual({
      stays: [],
      points: [
        { instant: utc("2026-10-01T03:00:00.123Z"), lat: 35.0116, lng: 135.7681 },
        { instant: utc("2026-10-01T03:05:00Z"), lat: -35.02, lng: -135.77 },
      ],
    });
  });

  it("reads a place visit as a stay and an activity segment as positions at its start and end", () => {
    const text = JSON.stringify({
      timelineObjects: [
        {
          placeVisit: {
            location: { latitudeE7: 350116000, longitudeE7: 1357681000, placeId: "made-up", address: "Somewhere", name: "A made-up place" },
            duration: { startTimestamp: "2026-10-01T01:00:00Z", endTimestamp: "2026-10-01T02:00:00Z" },
            placeConfidence: "HIGH_CONFIDENCE",
          },
        },
        {
          activitySegment: {
            startLocation: { latitudeE7: 350116000, longitudeE7: 1357681000 },
            endLocation: { latitudeE7: 350500000, longitudeE7: 1357500000 },
            duration: { startTimestampMs: String(utc("2026-10-01T02:00:00Z")), endTimestampMs: String(utc("2026-10-01T02:30:00Z")) },
            activityType: "WALKING",
          },
        },
      ],
    });
    expect(read(text)).toEqual({
      stays: [{ start: utc("2026-10-01T01:00:00Z"), end: utc("2026-10-01T02:00:00Z"), lat: 35.0116, lng: 135.7681 }],
      points: [
        { instant: utc("2026-10-01T02:00:00Z"), lat: 35.0116, lng: 135.7681 },
        { instant: utc("2026-10-01T02:30:00Z"), lat: 35.05, lng: 135.75 },
      ],
    });
  });

  it("reads a place visit whose duration is in milliseconds", () => {
    const text = JSON.stringify({
      timelineObjects: [
        { placeVisit: { location: { latitudeE7: 350000000, longitudeE7: 1350000000 }, duration: { startTimestampMs: String(utc("2026-10-01T01:00:00Z")), endTimestampMs: String(utc("2026-10-01T01:10:00Z")) } } },
      ],
    });
    expect(read(text).stays).toEqual([{ start: utc("2026-10-01T01:00:00Z"), end: utc("2026-10-01T01:10:00Z"), lat: 35, lng: 135 }]);
  });
});

// "anything else in the file is ignored, and so is an entry whose time or position cannot be read."
// Each file holds one entry that reads, so skipping the others is seen beside it.
describe("entries whose time or position cannot be read", () => {
  const good = { startTime: "2026-10-01T10:00:00+09:00", endTime: "2026-10-01T11:00:00+09:00", visit: { topCandidate: { placeLocation: { latLng: "35.1°, 135.1°" } } } };
  const goodStay = { start: utc("2026-10-01T01:00:00Z"), end: utc("2026-10-01T02:00:00Z"), lat: 35.1, lng: 135.1 };

  it("skips an Android segment whose start time cannot be read", () => {
    const text = JSON.stringify({
      semanticSegments: [good, { ...good, startTime: "yesterday afternoon", visit: { topCandidate: { placeLocation: { latLng: "35.2°, 135.2°" } } } }],
    });
    expect(read(text)).toEqual({ stays: [goodStay], points: [] });
  });

  it("skips an Android visit, path point, activity end or raw signal whose position cannot be read", () => {
    const text = JSON.stringify({
      semanticSegments: [
        good,
        { ...good, visit: { topCandidate: { placeLocation: { latLng: "somewhere near the river" } } } },
        { startTime: "2026-10-01T12:00:00+09:00", endTime: "2026-10-01T13:00:00+09:00", timelinePath: [{ point: "not a point", time: "2026-10-01T12:05:00+09:00" }, { point: "35.3°, 135.3°", time: "2026-10-01T12:10:00+09:00" }] },
        { startTime: "2026-10-01T14:00:00+09:00", endTime: "2026-10-01T14:30:00+09:00", activity: { start: { latLng: "35.4°, 135.4°" }, end: { latLng: "" } } },
      ],
      rawSignals: [{ position: { LatLng: "nowhere", timestamp: "2026-10-01T15:00:00+09:00" } }, { position: { LatLng: "35.5°, 135.5°", timestamp: "not a time" } }],
    });
    expect(read(text)).toEqual({
      stays: [goodStay],
      points: [
        { instant: utc("2026-10-01T03:10:00Z"), lat: 35.3, lng: 135.3 },
        { instant: utc("2026-10-01T05:00:00Z"), lat: 35.4, lng: 135.4 },
      ],
    });
  });

  it("skips an iPhone segment whose time or position cannot be read", () => {
    const text = JSON.stringify([
      { startTime: "2026-10-01T10:00:00+09:00", endTime: "2026-10-01T11:00:00+09:00", visit: { topCandidate: { placeLocation: "geo:35.1,135.1" } } },
      { startTime: "not a time", endTime: "2026-10-01T12:00:00+09:00", visit: { topCandidate: { placeLocation: "geo:35.2,135.2" } } },
      { startTime: "2026-10-01T12:00:00+09:00", endTime: "2026-10-01T13:00:00+09:00", visit: { topCandidate: { placeLocation: "geo:somewhere" } } },
    ]);
    expect(read(text)).toEqual({ stays: [goodStay], points: [] });
  });

  it("skips a Takeout location without E7 coordinates or a time", () => {
    const text = JSON.stringify({
      locations: [
        { latitudeE7: 350116000, longitudeE7: 1357681000, timestamp: "2026-10-01T03:00:00Z" },
        { latitude: 35.02, longitude: 135.77, timestamp: "2026-10-01T03:10:00Z" },
        { latitudeE7: 350200000, timestamp: "2026-10-01T03:20:00Z" },
        { latitudeE7: "north", longitudeE7: 1357700000, timestamp: "2026-10-01T03:30:00Z" },
        { latitudeE7: 350300000, longitudeE7: 1357800000 },
        { latitudeE7: 350400000, longitudeE7: 1357900000, timestamp: "last week" },
      ],
    });
    expect(read(text)).toEqual({ stays: [], points: [{ instant: utc("2026-10-01T03:00:00Z"), lat: 35.0116, lng: 135.7681 }] });
  });

  it("skips a Takeout place visit without a duration or a location", () => {
    const duration = { startTimestamp: "2026-10-01T01:00:00Z", endTimestamp: "2026-10-01T02:00:00Z" };
    const text = JSON.stringify({
      timelineObjects: [
        { placeVisit: { location: { latitudeE7: 351000000, longitudeE7: 1351000000 }, duration } },
        { placeVisit: { location: { latitudeE7: 352000000, longitudeE7: 1352000000 } } },
        { placeVisit: { location: { latitudeE7: 353000000, longitudeE7: 1353000000 }, duration: { startTimestamp: "soon", endTimestamp: "later" } } },
        { placeVisit: { location: { name: "A place with no point" }, duration } },
      ],
    });
    expect(read(text)).toEqual({ stays: [goodStay], points: [] });
  });

  it("skips a GPX point with a time but no latitude or longitude, or one that is not a number", () => {
    const text = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Made-up logger" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lon="135.3"><time>2026-10-01T02:00:00Z</time></wpt>
  <trk><trkseg>
    <trkpt><time>2026-10-01T03:00:00Z</time></trkpt>
    <trkpt lat="35.1"><time>2026-10-01T03:01:00Z</time></trkpt>
    <trkpt lat="north" lon="135.1"><time>2026-10-01T03:02:00Z</time></trkpt>
    <trkpt lat="35.2" lon="135.2"><time>not a time</time></trkpt>
    <trkpt lat="35.3" lon="135.3"><time>2026-10-01T03:04:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;
    expect(read(text)).toEqual({ stays: [], points: [{ instant: utc("2026-10-01T03:04:00Z"), lat: 35.3, lng: 135.3 }] });
  });
});

describe("what is not a location history it reads", () => {
  // "A file that cannot be read, or that is not a location history in a shape the app reads,
  // shows its error": the reader throws an Error with a plain, non-empty message.
  const refused: [string, string][] = [
    ["an empty file", ""],
    ["plain text", "Shopping list: tea, rice"],
    ["JSON cut short", '{"semanticSegments": [{"startTime": "2026-10-01T10:00:00+09:00"'],
    ["a JSON number", "42"],
    ["JSON of another kind", JSON.stringify({ type: "FeatureCollection", features: [] })],
    ["an XML file that is not GPX", '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document/></kml>'],
    ["a JPEG's first bytes read as text", "ÿØÿà\u0000\u0010JFIF\u0000"],
    // A list is read as an iPhone export only when it holds Timeline segments.
    ["a JSON list of numbers", "[1, 2, 3]"],
    ["a JSON list of something else", JSON.stringify([{ name: "Tea", price: 3 }, { name: "Rice", price: 2 }])],
  ];
  for (const [what, text] of refused) {
    it(`refuses ${what} with a plain message`, () => {
        let error: unknown;
      try {
        readLocationHistory(text);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(Error);
      // Not a slip of the reader's own code, such as reading a field of nothing.
      expect(error).not.toBeInstanceOf(TypeError);
      expect((error as Error).message.trim()).not.toBe("");
    });
  }

  it("reads a history with nothing in it as an empty history, not an error", () => {
    expect(readLocationHistory(JSON.stringify({ semanticSegments: [] }))).toEqual({ stays: [], points: [] });
    expect(readLocationHistory('<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"></gpx>')).toEqual({ stays: [], points: [] });
  });
});
