import { createClient } from '@supabase/supabase-js';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  CV_MAX_BYTES,
  CV_TYPES,
} from '../lib/file-content';
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from '../lib/photo-content';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required');

const storage = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
}).storage;

const buckets = [
  {
    name: 'cv',
    description: 'private, 10 MiB, PDF/DOC/DOCX only',
    options: {
      public: false,
      fileSizeLimit: CV_MAX_BYTES,
      allowedMimeTypes: Object.values(CV_TYPES).map(({ mime }) => mime),
    },
  },
  {
    name: 'attachment',
    description: 'private, 10 MiB, PDF/DOC/DOCX/PNG/JPEG only',
    options: {
      public: false,
      fileSizeLimit: ATTACHMENT_MAX_BYTES,
      allowedMimeTypes: Array.from(
        new Set(Object.values(ATTACHMENT_TYPES).map(({ mime }) => mime)),
      ),
    },
  },
  {
    name: 'photo',
    description: 'private, 2 MiB, JPEG/PNG/WebP only',
    options: {
      public: false,
      fileSizeLimit: PHOTO_MAX_BYTES,
      allowedMimeTypes: Object.values(PHOTO_TYPES).map(({ mime }) => mime),
    },
  },
] as const;

for (const { name, description, options } of buckets) {
  const existing = await storage.getBucket(name);
  const result = existing.data
    ? await storage.updateBucket(name, options)
    : await storage.createBucket(name, options);
  if (result.error) throw new Error(`Cannot configure the ${name} bucket`);
  console.log(`Storage bucket ${name} is ${description}`);
}
