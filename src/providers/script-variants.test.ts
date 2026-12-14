import { describe, expect, it } from "vitest";
import { scriptVariants } from "./script-variants";

// spec/features/map.md, "By name", "Traditional and Simplified Chinese find the same place": a name
// whose Chinese characters differ between the scripts is also searched for in the other script,
// "its Simplified form when any character has one (text mixing the scripts included), else its
// Traditional form, so at most two searches go out"; "a character with more than one Traditional
// form, such as 后 or 台, is converted only toward Simplified".

describe("scriptVariants", () => {
  it.each([
    ["豫園", ["豫園", "豫园"]],
    ["豫园", ["豫园", "豫園"]],
    ["天安門", ["天安門", "天安门"]],
    ["宽窄巷子", ["宽窄巷子", "寬窄巷子"]],
    // Japanese written with characters Traditional Chinese shares is searched in Simplified too.
    ["東京駅", ["東京駅", "东京駅"]],
  ])("%s also gives its other script", (text, expected) => {
    expect(scriptVariants(text)).toEqual(expected);
  });

  it.each(["Kiyomizu", "清水寺", "きよみず", "35.0147, 135.678", "", "一 2 three"])("%s has no other script and gives only itself", (text) => {
    expect(scriptVariants(text)).toEqual([text]);
  });

  it("gives at most two texts for text mixing both scripts, the second Simplified", () => {
    expect(scriptVariants("上海豫園 东方明珠")).toEqual(["上海豫園 东方明珠", "上海豫园 东方明珠"]);
  });

  it("converts characters with several Traditional forms only toward Simplified", () => {
    expect(scriptVariants("后海")).toEqual(["后海"]);
    expect(scriptVariants("台北")).toEqual(["台北"]);
    expect(scriptVariants("臺北")).toEqual(["臺北", "台北"]);
    expect(scriptVariants("後海")).toEqual(["後海", "后海"]);
  });

  // "Japanese forms (桜 for 櫻) are not converted."
  it("does not convert Japanese forms", () => {
    expect(scriptVariants("桜")).toEqual(["桜"]);
    expect(scriptVariants("櫻")).toEqual(["櫻", "樱"]);
  });

  it("keeps what is not Chinese as it was", () => {
    expect(scriptVariants("Starbucks 豫園店 #2")).toEqual(["Starbucks 豫園店 #2", "Starbucks 豫园店 #2"]);
  });
});
