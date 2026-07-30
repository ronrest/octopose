import { expect, test } from "playwright/test";
import {
  blendshapeGroups,
  blendshapeNames,
  getBlendshapeIndex,
  normalizeBlendshapeCategories,
} from "../../src/blendshapes/blendshapeCatalog";

test.describe("Blendshape score normalization", () => {
  test("should expose every requested model coefficient exactly once", () => {
    const groupedNames = blendshapeGroups.flatMap((group) => group.names);

    expect(blendshapeNames).toHaveLength(52);
    expect(groupedNames).toHaveLength(52);
    expect(new Set(blendshapeNames).size).toBe(52);
    expect(new Set(groupedNames)).toEqual(new Set(blendshapeNames));
    expect(blendshapeNames[0]).toBe("browDownLeft");
    expect(blendshapeNames.at(-1)).toBe("tongueOut");
  });

  test("should map by name, ignore neutral, fill omissions, and clamp invalid scores", () => {
    const scores = normalizeBlendshapeCategories([
      { categoryName: "_neutral", score: 0.92 },
      { categoryName: "mouthSmileLeft", score: 0.73 },
      { categoryName: "browDownRight", score: Number.NaN },
      { categoryName: "cheekPuff", score: 1.4 },
      { categoryName: "eyeBlinkLeft", score: -0.2 },
      { categoryName: "futureUnknownLabel", score: 0.88 },
    ]);

    expect(scores).toHaveLength(52);
    expect(scores[getBlendshapeIndex("mouthSmileLeft")]).toBeCloseTo(0.73);
    expect(scores[getBlendshapeIndex("cheekPuff")]).toBe(1);
    expect(scores[getBlendshapeIndex("eyeBlinkLeft")]).toBe(0);
    expect(scores[getBlendshapeIndex("browDownRight")]).toBe(0);
    expect(scores[getBlendshapeIndex("jawOpen")]).toBe(0);
  });
});
