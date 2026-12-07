import type { FaceDetector } from "@mediapipe/tasks-vision"

let pending: Promise<FaceDetector> | null = null

/**
 * MediaPipe's face detector (BlazeFace short range), loaded on first use
 * from our own site: the runtime from /mediapipe (copied from the npm
 * package by scripts/mediapipe-assets.mjs) and the model from /models.
 * Runs on the device; frames never leave the browser. Browser only.
 */
export function loadFaceDetector(): Promise<FaceDetector> {
  pending ??= (async () => {
    const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision")
    const files = await FilesetResolver.forVisionTasks("/mediapipe")
    return FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/models/blaze_face_short_range.tflite", delegate: "CPU" },
      runningMode: "VIDEO",
      minDetectionConfidence: 0.6,
    })
  })()
  // A failed load can be retried later (e.g. after a network hiccup).
  pending.catch(() => {
    pending = null
  })
  return pending
}
