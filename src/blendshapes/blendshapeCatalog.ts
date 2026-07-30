/**
 * The 52 expression coefficients published by the MediaPipe Blendshape V2 model card.
 *
 * This tuple intentionally excludes the SDK's auxiliary `_neutral` classification. Keeping one
 * canonical order lets the worker transfer scores as a compact Float32Array without repeating
 * category names on every frame.
 */
export const blendshapeNames = [
  "browDownLeft",
  "browDownRight",
  "browInnerUp",
  "browOuterUpLeft",
  "browOuterUpRight",
  "cheekPuff",
  "cheekSquintLeft",
  "cheekSquintRight",
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "eyeLookDownLeft",
  "eyeLookDownRight",
  "eyeLookInLeft",
  "eyeLookInRight",
  "eyeLookOutLeft",
  "eyeLookOutRight",
  "eyeLookUpLeft",
  "eyeLookUpRight",
  "eyeSquintLeft",
  "eyeSquintRight",
  "eyeWideLeft",
  "eyeWideRight",
  "jawForward",
  "jawLeft",
  "jawOpen",
  "jawRight",
  "mouthClose",
  "mouthDimpleLeft",
  "mouthDimpleRight",
  "mouthFrownLeft",
  "mouthFrownRight",
  "mouthFunnel",
  "mouthLeft",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthPressLeft",
  "mouthPressRight",
  "mouthPucker",
  "mouthRight",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthShrugLower",
  "mouthShrugUpper",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "noseSneerLeft",
  "noseSneerRight",
  "tongueOut",
] as const;

export type BlendshapeName = (typeof blendshapeNames)[number];

export interface BlendshapeGroup {
  description: string;
  name: string;
  names: readonly BlendshapeName[];
}

/** Related display groups that keep left/right pairs next to one another. */
export const blendshapeGroups: readonly BlendshapeGroup[] = [
  {
    name: "Brows",
    description: "Inner, outer, and downward brow motion",
    names: ["browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight"],
  },
  {
    name: "Eyes",
    description: "Blink, gaze, squint, and eye-width estimates",
    names: [
      "eyeBlinkLeft",
      "eyeBlinkRight",
      "eyeLookDownLeft",
      "eyeLookDownRight",
      "eyeLookInLeft",
      "eyeLookInRight",
      "eyeLookOutLeft",
      "eyeLookOutRight",
      "eyeLookUpLeft",
      "eyeLookUpRight",
      "eyeSquintLeft",
      "eyeSquintRight",
      "eyeWideLeft",
      "eyeWideRight",
    ],
  },
  {
    name: "Cheeks & nose",
    description: "Puff, cheek tension, and nose sneer",
    names: ["cheekPuff", "cheekSquintLeft", "cheekSquintRight", "noseSneerLeft", "noseSneerRight"],
  },
  {
    name: "Jaw",
    description: "Jaw opening and directional movement",
    names: ["jawForward", "jawLeft", "jawOpen", "jawRight"],
  },
  {
    name: "Mouth form",
    description: "Central lip shape, rolls, shrugs, and tongue",
    names: [
      "mouthClose",
      "mouthFunnel",
      "mouthPucker",
      "mouthRollLower",
      "mouthRollUpper",
      "mouthShrugLower",
      "mouthShrugUpper",
      "tongueOut",
    ],
  },
  {
    name: "Mouth sides",
    description: "Paired corner, lip-edge, smile, and stretch motion",
    names: [
      "mouthDimpleLeft",
      "mouthDimpleRight",
      "mouthFrownLeft",
      "mouthFrownRight",
      "mouthLeft",
      "mouthLowerDownLeft",
      "mouthLowerDownRight",
      "mouthPressLeft",
      "mouthPressRight",
      "mouthRight",
      "mouthSmileLeft",
      "mouthSmileRight",
      "mouthStretchLeft",
      "mouthStretchRight",
      "mouthUpperUpLeft",
      "mouthUpperUpRight",
    ],
  },
];

interface BlendshapeCategoryLike {
  categoryName: string;
  score: number;
}

const blendshapeIndexes = new Map<BlendshapeName, number>(
  blendshapeNames.map((name, index) => [name, index]),
);

/** Returns the stable transfer-array index for one named coefficient. */
export function getBlendshapeIndex(name: BlendshapeName): number {
  const index = blendshapeIndexes.get(name);
  if (index === undefined) {
    throw new Error(`Unknown blendshape name: ${name}`);
  }
  return index;
}

/**
 * Converts name-based MediaPipe categories to the app's complete fixed-width score array.
 *
 * Unknown and auxiliary labels are ignored, omitted expected labels become zero, and non-finite or
 * out-of-range values are clamped to the model's documented [0, 1] coefficient range.
 */
export function normalizeBlendshapeCategories(
  categories: readonly BlendshapeCategoryLike[],
): Float32Array {
  const scores = new Float32Array(blendshapeNames.length);
  for (const category of categories) {
    const index = blendshapeIndexes.get(category.categoryName as BlendshapeName);
    if (index === undefined) {
      continue;
    }
    const finiteScore = Number.isFinite(category.score) ? category.score : 0;
    scores[index] = Math.min(Math.max(finiteScore, 0), 1);
  }
  return scores;
}
