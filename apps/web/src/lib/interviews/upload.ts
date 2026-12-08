/**
 * Uploads a recording straight to Supabase Storage through the signed upload
 * link from apps/api (chunk 5.5). XMLHttpRequest rather than fetch, because
 * only it reports upload progress, and a 30 MB file takes a while on a
 * phone connection. Same request as supabase-js's uploadToSignedUrl.
 */

export class UploadError extends Error {
  constructor(readonly status: number) {
    super(`upload failed (${status})`)
  }
}

export function uploadRecording(
  url: string,
  blob: Blob,
  onProgress: (fraction: number) => void,
  request: XMLHttpRequest = new XMLHttpRequest()
): Promise<void> {
  return new Promise((resolve, reject) => {
    const body = new FormData()
    body.append("cacheControl", "3600")
    body.append("", blob)
    request.open("PUT", url)
    // The link may replace an earlier, unfinished try.
    request.setRequestHeader("x-upsert", "true")
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total) onProgress(event.loaded / event.total)
    }
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new UploadError(request.status))
    request.onerror = () => reject(new UploadError(0))
    request.ontimeout = () => reject(new UploadError(0))
    request.send(body)
  })
}
