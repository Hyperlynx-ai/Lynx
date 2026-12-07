#!/usr/bin/env node
/**
 * Copies MediaPipe's WebAssembly runtime from the installed
 * @mediapipe/tasks-vision package into public/mediapipe/, so the interview
 * camera check (roadmap 5.2) loads it from our own site: no CDN, and camera
 * frames never leave the browser. The files are about 15 MB, so they are
 * copied at dev and build time instead of being committed (public/mediapipe
 * is git-ignored). The face model itself is small and committed in
 * public/models/ (docs/third-party.md).
 *
 *   node scripts/mediapipe-assets.mjs   (run by `pnpm dev` and `pnpm build`)
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(join(web, "package.json"))
// The package only exports its files by name (not package.json).
const source = dirname(require.resolve("@mediapipe/tasks-vision/vision_wasm_internal.js"))
const target = join(web, "public", "mediapipe")

// FilesetResolver.forVisionTasks(basePath) loads these two (the non-module build).
const FILES = ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]

mkdirSync(target, { recursive: true })
for (const file of FILES) {
  const from = join(source, file)
  const to = join(target, file)
  if (existsSync(to) && statSync(to).size === statSync(from).size) continue
  copyFileSync(from, to)
  console.log(`✓ public/mediapipe/${file}`)
}
