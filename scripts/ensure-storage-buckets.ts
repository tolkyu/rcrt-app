import { createClient } from '@supabase/supabase-js';
import { CV_MAX_BYTES, CV_TYPES } from '../lib/file-content';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key)
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required');

const storage = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
}).storage;
const options = {
  public: false,
  fileSizeLimit: CV_MAX_BYTES,
  allowedMimeTypes: Object.values(CV_TYPES).map(({ mime }) => mime),
};

const existing = await storage.getBucket('cv');
const result = existing.data
  ? await storage.updateBucket('cv', options)
  : await storage.createBucket('cv', options);
if (result.error) throw new Error('Cannot configure the cv bucket');
console.log('Storage bucket cv is private, 10 MiB, PDF/DOC/DOCX only');
