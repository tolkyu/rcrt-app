import { createHash } from 'node:crypto';
import type {
  FileStorage,
  StoredObject,
} from '../../server/integrations/storage';

export interface IssuedReadUrl {
  readonly key: string;
  readonly ttlSeconds: number;
  readonly download: string | undefined;
}

export class FakeFileStorage implements FileStorage {
  readonly objects = new Map<string, Uint8Array>();
  readonly issued: IssuedReadUrl[] = [];
  readonly removed: string[] = [];
  failReads = false;

  put(bucket: string, key: string, bytes: Uint8Array) {
    this.objects.set(`${bucket}/${key}`, bytes);
  }

  etagOf(bucket: string, key: string) {
    const bytes = this.objects.get(`${bucket}/${key}`);
    return bytes ? createHash('md5').update(bytes).digest('hex') : null;
  }

  createUploadUrl(bucket: string, key: string) {
    return Promise.resolve(
      `https://storage.test/upload/${bucket}/${key}?token=upload-secret`,
    );
  }

  stat(bucket: string, key: string): Promise<StoredObject | null> {
    const bytes = this.objects.get(`${bucket}/${key}`);
    return Promise.resolve(
      bytes ? { size: bytes.length, etag: this.etagOf(bucket, key)! } : null,
    );
  }

  readRange(bucket: string, key: string, start: number, end: number) {
    const bytes = this.objects.get(`${bucket}/${key}`);
    if (this.failReads || !bytes) return Promise.resolve(null);
    return Promise.resolve(bytes.slice(start, end + 1));
  }

  remove(bucket: string, key: string) {
    this.objects.delete(`${bucket}/${key}`);
    this.removed.push(`${bucket}/${key}`);
    return Promise.resolve();
  }

  createReadUrl(
    bucket: string,
    key: string,
    ttlSeconds: number,
    download: string | undefined,
  ) {
    this.issued.push({ key: `${bucket}/${key}`, ttlSeconds, download });
    return Promise.resolve(
      `https://storage.test/read/${bucket}/${key}?token=read-secret`,
    );
  }
}
