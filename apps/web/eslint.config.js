import { config } from "@lynx/config/eslint/next"

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...config,
  // MediaPipe's runtime, copied from node_modules by scripts/mediapipe-assets.mjs.
  { ignores: ["public/mediapipe/**"] },
]
