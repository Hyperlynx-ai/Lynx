import type { ObjectDetector } from "@mediapipe/tasks-vision"

let pending: Promise<ObjectDetector> | null = null

/**
 * MediaPipe's object detector (EfficientDet-Lite0, int8, COCO classes) for
 * proctoring's "phone in view" (chunk 5.6), limited to the "cell phone"
 * class. Loaded on first use from our own site like the face detector (the
 * 4.6 MB model is in public/models/). Runs on the device; frames never leave
 * the browser. Browser only.
 */
export function loadPhoneDetector(): Promise<ObjectDetector> {
  pending ??= (async () => {
    const { ObjectDetector, FilesetResolver } = await import("@mediapipe/tasks-vision")
    const files = await FilesetResolver.forVisionTasks("/mediapipe")
    return ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/models/efficientdet_lite0.tflite", delegate: "CPU" },
      runningMode: "VIDEO",
      scoreThreshold: 0.5,
      maxResults: 3,
      categoryAllowlist: ["cell phone"],
    })
  })()
  // A failed load can be retried later (e.g. after a network hiccup).
  pending.catch(() => {
    pending = null
  })
  return pending
}
