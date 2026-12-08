import { z } from 'zod';
import { uuid } from './uuid';

export const FILE_INTENT_RATE_LIMIT = {
  perUser: 20,
  windowSeconds: 60,
} as const;
export const FILE_COMPLETE_RATE_LIMIT = {
  perUser: 30,
  windowSeconds: 60,
} as const;
export const FILE_URL_RATE_LIMIT = { perUser: 60, windowSeconds: 60 } as const;

export const uploadIntentSchema = z
  .object({
    purpose: z.literal('cv'),
    entityType: z.literal('candidate'),
    entityId: uuid,
    filename: z.string().min(1).max(255),
    size: z.int().positive(),
    mime: z.string().min(1).max(120),
  })
  .strict()
  .meta({
    id: 'FileUploadIntentInput',
    description:
      'Declared name, size and type of one CV. PDF, DOC or DOCX up to 10 MiB; the declared type must match the extension.',
  });
export type UploadIntentInput = z.output<typeof uploadIntentSchema>;

export const uploadIntentResponseSchema = z
  .object({
    fileId: z.uuid(),
    uploadUrl: z.url(),
    contentType: z.string(),
  })
  .meta({
    id: 'FileUploadIntent',
    description:
      'Single-use signed upload target in a private bucket; the browser sends the bytes there, then calls `complete`. The URL is a secret: never store or log it.',
  });

export const fileIdParamsSchema = z.object({ fileId: uuid });

export const fileCompleteResponseSchema = z
  .object({
    fileId: z.uuid(),
    kind: z.literal('CV'),
    version: z.int().positive(),
    previewable: z.boolean(),
  })
  .meta({ id: 'FileComplete' });

export const fileUrlQuerySchema = z
  .object({
    disposition: z.enum(['inline', 'attachment']).default('attachment'),
  })
  .meta({
    id: 'FileUrlQuery',
    description:
      '`inline` is honoured for PDF only; DOC and DOCX are always downloaded.',
  });
export type FileUrlQuery = z.output<typeof fileUrlQuerySchema>;

export const fileUrlResponseSchema = z
  .object({
    url: z.url(),
    expiresAt: z.iso.datetime(),
    disposition: z.enum(['inline', 'attachment']),
    scanned: z.literal(false),
  })
  .meta({
    id: 'FileUrl',
    description:
      'Bearer URL valid for 60 seconds, minted on demand. `scanned` is false until antivirus lands (Phase 7).',
  });
