import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_THIRD_PERSON_CAMERA_PRESET,
  loadThirdPersonCameraPreset,
  THIRD_PERSON_CAMERA_PRESETS,
} from "./cameraPresets";

test("third-person camera presets have increasing distances and heights", () => {
  assert.deepEqual(THIRD_PERSON_CAMERA_PRESETS.Normal, { distance: 6, height: 1.2 });
  assert.ok(THIRD_PERSON_CAMERA_PRESETS.Close.distance < THIRD_PERSON_CAMERA_PRESETS.Normal.distance);
  assert.ok(THIRD_PERSON_CAMERA_PRESETS.Far.distance > THIRD_PERSON_CAMERA_PRESETS.Normal.distance);
  assert.ok(THIRD_PERSON_CAMERA_PRESETS.Close.height < THIRD_PERSON_CAMERA_PRESETS.Normal.height);
  assert.ok(THIRD_PERSON_CAMERA_PRESETS.Far.height > THIRD_PERSON_CAMERA_PRESETS.Normal.height);
});

test("camera preset storage loads valid choices and defaults invalid values to Normal", () => {
  assert.equal(loadThirdPersonCameraPreset("Far"), "Far");
  assert.equal(loadThirdPersonCameraPreset("unknown"), DEFAULT_THIRD_PERSON_CAMERA_PRESET);
  assert.equal(loadThirdPersonCameraPreset(null), DEFAULT_THIRD_PERSON_CAMERA_PRESET);
});
