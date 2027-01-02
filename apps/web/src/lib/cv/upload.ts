import { createClient } from "@/lib/supabase/client"

/**
 * Puts a file straight from the browser into the private `cvs` bucket, in the
 * user's own folder (cvs/<user id>/<random name>). Null when that failed.
 */
export async function uploadToCvs(
  userId: string,
  file: File,
  type: { extension: string; mediaType: string }
): Promise<string | null> {
  const path = `${userId}/${crypto.randomUUID().replaceAll("-", "")}.${type.extension}`
  const { error } = await createClient()
    .storage.from("cvs")
    .upload(path, file, { contentType: type.mediaType, upsert: false })
  return error ? null : path
}
