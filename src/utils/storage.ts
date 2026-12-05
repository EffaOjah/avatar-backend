import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export const supabase = createClient(supabaseUrl, supabaseServiceKey);

export type StorageBucket = 'avatars' | 'businesses' | 'categories' | 'products' | 'verifications';

/**
 * Uploads a file buffer to a Supabase Storage bucket.
 * Returns the public URL of the uploaded file.
 */
export const uploadFile = async (
  bucket: StorageBucket,
  path: string,
  buffer: Buffer,
  mimetype: string
): Promise<string> => {
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, buffer, {
      contentType: mimetype,
      upsert: true, // Overwrite if the file already exists
    });

  if (error) {
    throw new Error(`Storage upload failed: ${error.message}`);
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
};

/**
 * Uploads a file buffer to a private Supabase Storage bucket (e.g. KYC documents).
 * Returns the internal storage path (never a public URL).
 */
export const uploadPrivateFile = async (
  bucket: StorageBucket,
  path: string,
  buffer: Buffer,
  mimetype: string
): Promise<string> => {
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, buffer, {
      contentType: mimetype,
      upsert: true,
    });

  if (error) {
    throw new Error(`Private storage upload failed: ${error.message}`);
  }

  return path;
};

/**
 * Generates a short-lived signed URL for viewing a private file.
 */
export const createSignedFileUrl = async (
  bucket: StorageBucket,
  path: string,
  expiresInSeconds: number = 300
): Promise<string> => {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Failed to generate signed URL: ${error?.message || 'Unknown error'}`);
  }

  return data.signedUrl;
};

/**
 * Deletes a file from a Supabase Storage bucket.
 */
export const deleteFile = async (bucket: StorageBucket, path: string): Promise<void> => {
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) {
    throw new Error(`Storage delete failed: ${error.message}`);
  }
};
