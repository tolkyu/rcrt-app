import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { supabaseAuthConfig, supabaseSecretKey } from '../../auth/config';
import { StorageUnavailableError } from '../../http/errors';

export const CV_BUCKET = 'cv';
export const ATTACHMENT_BUCKET = 'attachment';
export const PHOTO_BUCKET = 'photo';
export const POLYGRAPH_BUCKET = 'polygraph';
export const OFFER_BUCKET = 'offer';
export const UPLOAD_TOKEN_TTL_SECONDS = 7200;
const TIMEOUT_MS = 10_000;
const RANGE_URL_SECONDS = 30;

export interface StoredObject {
  readonly size: number;
  readonly etag: string;
  readonly contentType: string | null;
}

export interface FileStorage {
  createUploadUrl(bucket: string, key: string): Promise<string>;
  stat(bucket: string, key: string): Promise<StoredObject | null>;
  readRange(
    bucket: string,
    key: string,
    start: number,
    end: number,
  ): Promise<Uint8Array | null>;
  download(
    bucket: string,
    key: string,
    maxBytes: number,
  ): Promise<Uint8Array | null>;
  upload(
    bucket: string,
    key: string,
    body: Uint8Array,
    options: {
      readonly contentType: string;
      readonly cacheSeconds: number;
    },
  ): Promise<void>;
  remove(bucket: string, key: string): Promise<void>;
  createReadUrl(
    bucket: string,
    key: string,
    ttlSeconds: number,
    download: string | undefined,
  ): Promise<string>;
}

const unavailable = (): never => {
  throw new StorageUnavailableError();
};

const MISSING_STATUSES = new Set(['404']);
const isMissing = (error: object) =>
  ['status', 'statusCode'].some(
    (key) =>
      key in error &&
      MISSING_STATUSES.has(String((error as Record<string, unknown>)[key])),
  );

export function createSupabaseFileStorage(): FileStorage {
  const client = createClient(supabaseAuthConfig().url, supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
    },
  }).storage;

  const readUrl = async (
    bucket: string,
    key: string,
    ttl: number,
    download?: string,
  ) => {
    const { data, error } = await client.from(bucket).createSignedUrl(key, ttl);
    if (error || !data) return unavailable();
    if (!download) return data.signedUrl;
    const url = new URL(data.signedUrl);
    url.searchParams.set('download', download);
    return url.toString();
  };

  return {
    async createUploadUrl(bucket, key) {
      const { data, error } = await client
        .from(bucket)
        .createSignedUploadUrl(key, { upsert: false });
      return error || !data ? unavailable() : data.signedUrl;
    },
    async stat(bucket, key) {
      const { data, error } = await client.from(bucket).info(key);
      if (error) return isMissing(error) ? null : unavailable();
      return typeof data?.size === 'number' && data.etag
        ? {
            size: data.size,
            etag: data.etag,
            contentType: data.contentType ?? null,
          }
        : unavailable();
    },
    async readRange(bucket, key, start, end) {
      const url = await readUrl(bucket, key, RANGE_URL_SECONDS);
      const response = await fetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(unavailable);
      if (response.status === 404 || response.status === 416) return null;
      if (response.status !== 206 && response.status !== 200) unavailable();
      const body = new Uint8Array(await response.arrayBuffer());
      return response.status === 206 ? body : body.slice(start, end + 1);
    },
    async download(bucket, key, maxBytes) {
      const url = await readUrl(bucket, key, RANGE_URL_SECONDS);
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(unavailable);
      if (response.status === 404) return null;
      if (!response.ok) unavailable();
      const declared = Number(response.headers.get('content-length'));
      if (declared > maxBytes) return null;
      const body = new Uint8Array(await response.arrayBuffer());
      return body.length > maxBytes ? null : body;
    },
    async upload(bucket, key, body, { contentType, cacheSeconds }) {
      const { error } = await client.from(bucket).upload(key, body, {
        contentType,
        cacheControl: String(cacheSeconds),
        upsert: false,
      });
      if (error) unavailable();
    },
    async remove(bucket, key) {
      const { error } = await client.from(bucket).remove([key]);
      if (error) unavailable();
    },
    createReadUrl: readUrl,
  };
}

let shared: FileStorage | undefined;
export function fileStorage(): FileStorage {
  shared ??= createSupabaseFileStorage();
  return shared;
}
