import { createClient } from '@supabase/supabase-js';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  CV_MAX_BYTES,
  CV_TYPES,
} from '../lib/file-content';
import { OFFER_FILE_MAX_BYTES, OFFER_FILE_MIME } from '../lib/offer-options';
import {
  POLYGRAPH_FILE_MAX_BYTES,
  POLYGRAPH_FILE_MIME,
} from '../lib/polygraph-options';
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
  {
    name: 'polygraph',
    description: 'private, 15 MiB, PDF only',
    options: {
      public: false,
      fileSizeLimit: POLYGRAPH_FILE_MAX_BYTES,
      allowedMimeTypes: Array.of<string>(POLYGRAPH_FILE_MIME),
    },
  },
  {
    name: 'offer',
    description: 'private, 5 MiB, PDF only',
    options: {
      public: false,
      fileSizeLimit: OFFER_FILE_MAX_BYTES,
      allowedMimeTypes: Array.of<string>(OFFER_FILE_MIME),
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
