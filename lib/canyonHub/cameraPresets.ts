export const THIRD_PERSON_CAMERA_KEY = "canyonHub.thirdPersonCameraPreset";

export const THIRD_PERSON_CAMERA_PRESETS = {
  Close: { distance: 4.5, height: 0.9 },
  Normal: { distance: 6, height: 1.2 },
  Far: { distance: 7.5, height: 1.5 },
} as const;

export type ThirdPersonCameraPreset = keyof typeof THIRD_PERSON_CAMERA_PRESETS;
export const DEFAULT_THIRD_PERSON_CAMERA_PRESET: ThirdPersonCameraPreset = "Normal";

export function loadThirdPersonCameraPreset(value: string | null): ThirdPersonCameraPreset {
  return value && Object.hasOwn(THIRD_PERSON_CAMERA_PRESETS, value)
    ? value as ThirdPersonCameraPreset
    : DEFAULT_THIRD_PERSON_CAMERA_PRESET;
}
