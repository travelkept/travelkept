import { describe, expect, it } from "vitest";
import {
  copyName, findListText, nameListText, readFoundPoints, readNames,
  type LogId, type NameRow, type PlaceId, type ToFindRow,
} from "../src/domain";
import { en } from "../src/ui/words/en";
import { zhHant } from "../src/ui/words/zh-hant";

// spec/platform.md, "The interface language" (the user's decision, January 2027): the text copied
// to an assistant and a copied trip's suffix follow the interface language, while what an answer is
// read by is the same in every language.

const instant = Date.UTC(2026, 9, 21, 5, 20);
const time = { instant, zone: { kind: "offset", minutes: 540 }, zoneSource: "trip" } as const;
const findRows: ToFindRow[] = [{ id: "a1" as LogId, name: "Night bus", area: "Nara", logs: [{ id: "a1", tripId: "t", time, createdAt: 0 } as ToFindRow["logs"][number]] }];
const nameRows = [{ id: "p1" as PlaceId, lat: 34.6851, lng: 135.843, first: time }] as unknown as NameRow[];

const englishFind = [
  "Please find the location of each place below, using web search. I only want points you found on a real page, so do not guess or invent any.",
  "",
  "Each line is: id | name | area | date. The area, when given, is the town or district to look in; the date is when I visited.",
  "",
  "Answer with a JSON array and nothing else, one object per line, one for each place, in this form:",
  '{"id": "<the id>", "name": "<the name of the place you found>", "lat": 35.0, "lng": 135.0, "found": true, "source": "<the page the point came from>", "sure": true}',
  'Use the id from the line. If you cannot find the place, answer with "lat" and "lng" null and "found" false. Set "sure" to false when you are not sure it is the right place.',
  "",
  "a1 | Night bus | Nara | 2026-10-21",
].join("\n");

const englishName = [
  "Please say what place is at each point below, searching the web and maps. I only want names you found on a real page or map, so do not guess or invent any.",
  "",
  "Each line is: id | latitude, longitude | date and time. The point is rounded to about 10 metres, and the time is when I was there, so name the shop, restaurant, sight or station that would have been there then.",
  "",
  "Answer with a JSON array and nothing else, one object per line, one for each place, in this form:",
  '{"id": "<the id>", "name": "<the name of the place>", "kind": "<what kind of place it is, in a few words>", "found": true, "source": "<the page or map the name came from>", "sure": true}',
  'Use the id from the line. If you cannot find the place, answer with "name" null and "found" false: not found is a good answer, a guess is not. Set "sure" to false when you are not sure it is the right place.',
  "",
  "p1 | 34.6851, 135.8430 | 2026-10-21 14:20",
].join("\n");

const zhFind = findListText(findRows, zhHant.assistant.findList);
const zhName = nameListText(nameRows, zhHant.assistant.nameList);
const exampleOf = (text: string) => text.split("\n").find((line) => line.startsWith("{")) ?? "";
const dataOf = (text: string) => text.split("\n").at(-1);

describe("the text copied to an assistant", () => {
  it("is unchanged in English, by default and from the English catalogue", () => {
    expect(findListText(findRows)).toBe(englishFind);
    expect(findListText(findRows, en.assistant.findList)).toBe(englishFind);
    expect(nameListText(nameRows)).toBe(englishName);
    expect(nameListText(nameRows, en.assistant.nameList)).toBe(englishName);
  });

  it("keeps the data lines, the keys and the example's shape in Chinese", () => {
    expect(dataOf(zhFind)).toBe(dataOf(englishFind));
    expect(dataOf(zhName)).toBe(dataOf(englishName));
    expect(exampleOf(zhFind)).toBe('{"id": "<該行的 id>", "name": "<你找到的地點名稱>", "lat": 35.0, "lng": 135.0, "found": true, "source": "<查到這個位置的網頁>", "sure": true}');
    expect(exampleOf(zhName)).toBe('{"id": "<該行的 id>", "name": "<地點名稱>", "kind": "<用幾個字說明這是哪一類地點>", "found": true, "source": "<查到這個名稱的網頁或地圖>", "sure": true}');
    for (const token of ['"lat"', '"lng"', '"found"', '"sure"', "null", "false"]) expect(zhFind).toContain(token);
    for (const token of ['"name"', '"found"', '"sure"', "null", "false"]) expect(zhName).toContain(token);
  });

  const answerIn = (example: string, values: Record<string, string>) => {
    const filled = Object.entries(values).reduce((line, [placeholder, value]) => line.replace(placeholder, value), example);
    return `好的，以下是查到的結果：\n\`\`\`json\n[\n${filled}\n]\n\`\`\`\n希望有幫助。`;
  };

  it("has its answer for points read as asked", () => {
    const answer = answerIn(exampleOf(zhFind), { "<該行的 id>": "a1", "<你找到的地點名稱>": "夜行巴士站", "<查到這個位置的網頁>": "https://example.com" });
    expect(readFoundPoints(answer, findRows)).toEqual({
      kind: "read", notFound: 0, unmatched: 0,
      points: [{ row: "a1", lat: 35, lng: 135, name: "夜行巴士站", source: "https://example.com", sure: true }],
    });
  });

  it("has its answer for names read as asked", () => {
    const answer = answerIn(exampleOf(zhName), { "<該行的 id>": "p1", "<地點名稱>": "春日大社", "<用幾個字說明這是哪一類地點>": "神社", "<查到這個名稱的網頁或地圖>": "地圖" });
    expect(readNames(answer, nameRows)).toEqual({
      kind: "read", notFound: 0, unmatched: 0,
      names: [{ place: "p1", name: "春日大社", kind: "神社", source: "地圖", sure: true }],
    });
  });
});

describe("a copied trip's name", () => {
  const english = en.tripDialogs.copySuffix;
  const chinese = zhHant.tripDialogs.copySuffix;

  it("takes (copy) in English", () => {
    expect(copyName("Kyoto", ["Kyoto"], english)).toBe("Kyoto (copy)");
    expect(copyName("Kyoto", ["Kyoto (copy)"], english)).toBe("Kyoto (copy 2)");
  });

  it("takes （副本） in Chinese, with no space before it", () => {
    expect(copyName("京都", ["京都"], chinese)).toBe("京都（副本）");
    expect(copyName("京都", ["京都（副本）"], chinese)).toBe("京都（副本 2）");
    expect(copyName("京都", ["京都（副本）", "京都（副本 2）"], chinese)).toBe("京都（副本 3）");
  });

  it("compares names exactly, so the other language's copy blocks nothing", () => {
    expect(copyName("Kyoto", ["Kyoto (copy)"], chinese)).toBe("Kyoto（副本）");
    expect(copyName("Kyoto", ["Kyoto（副本）"], english)).toBe("Kyoto (copy)");
  });
});
