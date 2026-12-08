import { describe, expect, it } from "vitest"

import { pickFormat } from "./recorder"
import { UploadError, uploadRecording } from "./upload"

/** Just enough XMLHttpRequest to see what the upload sends and to answer it. */
function fakeRequest(status: number) {
  const sent: { method?: string; url?: string; headers: Record<string, string>; body?: unknown } = {
    headers: {},
  }
  const request = {
    status,
    upload: {} as {
      onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void
    },
    onload: null as null | (() => void),
    onerror: null as null | (() => void),
    ontimeout: null as null | (() => void),
    open(method: string, url: string) {
      Object.assign(sent, { method, url })
    },
    setRequestHeader(name: string, value: string) {
      sent.headers[name] = value
    },
    send(body: unknown) {
      sent.body = body
      request.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 })
      if (status === 0) request.onerror?.()
      else request.onload?.()
    },
  }
  return { request: request as unknown as XMLHttpRequest, sent }
}

describe("uploading a recording (5.5)", () => {
  it("PUTs the file to the signed link and reports progress", async () => {
    const { request, sent } = fakeRequest(200)
    const progress: number[] = []
    const blob = new Blob(["video"], { type: "video/webm" })
    await uploadRecording(
      "https://storage.test/upload?token=t",
      blob,
      (f) => progress.push(f),
      request
    )
    expect(sent).toMatchObject({
      method: "PUT",
      url: "https://storage.test/upload?token=t",
      headers: { "x-upsert": "true" },
    })
    const form = sent.body as FormData
    expect((form.get("") as Blob).type).toBe("video/webm")
    expect(progress).toEqual([0.5])
  })

  it("fails with the status, or 0 when the network dropped", async () => {
    const blob = new Blob(["video"])
    await expect(uploadRecording("u", blob, () => {}, fakeRequest(413).request)).rejects.toEqual(
      new UploadError(413)
    )
    await expect(uploadRecording("u", blob, () => {}, fakeRequest(0).request)).rejects.toEqual(
      new UploadError(0)
    )
  })
})

describe("choosing the recording format", () => {
  it("prefers WebM, falls back to MP4 (Safari), or none", () => {
    expect(pickFormat(() => true)?.mediaType).toBe("video/webm")
    expect(pickFormat((t) => t.startsWith("video/mp4"))?.mediaType).toBe("video/mp4")
    expect(pickFormat(() => false)).toBeNull()
  })
})
