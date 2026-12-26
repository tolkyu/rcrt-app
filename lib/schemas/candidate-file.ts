import { z } from 'zod';
import { uuid } from './uuid';

export const ATTACHMENT_LIMIT = 200;

export const FILE_INTENT_RATE_LIMIT = {
  perUser: 20,
  windowSeconds: 60,
} as const;
export const FILE_COMPLETE_RATE_LIMIT = {
  perUser: 30,
  windowSeconds: 60,
} as const;
export const FILE_URL_RATE_LIMIT = { perUser: 60, windowSeconds: 60 } as const;
export const PHOTO_URL_RATE_LIMIT = { perUser: 60, windowSeconds: 60 } as const;

const intentFields = {
  entityType: z.literal('candidate'),
  entityId: uuid,
  filename: z.string().min(1).max(255),
  size: z.int().positive(),
  mime: z.string().min(1).max(120),
};

const cvIntentSchema = z
  .object({ purpose: z.literal('cv'), ...intentFields })
  .strict()
  .meta({
    id: 'FileUploadIntentCv',
    description:
      'Declared name, size and type of one CV. PDF, DOC or DOCX up to 10 MiB; the declared type must match the extension.',
  });

const attachmentIntentSchema = z
  .object({ purpose: z.literal('attachment'), ...intentFields })
  .strict()
  .meta({
    id: 'FileUploadIntentAttachment',
    description:
      'Declared name, size and type of one candidate attachment. PDF, DOC, DOCX, PNG or JPEG up to 10 MiB; the declared type must match the extension.',
  });

const photoIntentSchema = z
  .object({
    purpose: z.literal('photo'),
    ...intentFields,
    expectedVersion: z.int().positive(),
  })
  .strict()
  .meta({
    id: 'FileUploadIntentPhoto',
    description:
      'Declared name, size and type of the candidate photo. JPEG, PNG or WebP up to 2 MiB; the declared type must match the extension. The name is only checked, never stored. `expectedVersion` is the candidate card version the photo is linked against when the upload completes.',
  });

const polygraphIntentSchema = z
  .object({
    purpose: z.literal('polygraph'),
    ...intentFields,
    entityType: z.literal('application'),
  })
  .strict()
  .meta({
    id: 'FileUploadIntentPolygraph',
    description:
      'Declared name, size and type of one polygraph conclusion. PDF only, up to 15 MiB. The name is only checked, never stored.',
  });

export const uploadIntentSchema = z
  .discriminatedUnion('purpose', [
    cvIntentSchema,
    attachmentIntentSchema,
    photoIntentSchema,
    polygraphIntentSchema,
  ])
  .meta({ id: 'FileUploadIntentInput' });
export type UploadIntentInput = z.output<typeof uploadIntentSchema>;
export type CvIntentInput = z.output<typeof cvIntentSchema>;
export type AttachmentIntentInput = z.output<typeof attachmentIntentSchema>;
export type PhotoIntentInput = z.output<typeof photoIntentSchema>;
export type PolygraphIntentInput = z.output<typeof polygraphIntentSchema>;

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
  .discriminatedUnion('kind', [
    z.object({
      fileId: z.uuid(),
      kind: z.enum(['CV', 'ATTACHMENT']),
      version: z.int().positive(),
      previewable: z.boolean(),
    }),
    z.object({
      fileId: z.uuid(),
      kind: z.literal('PHOTO'),
      candidateVersion: z.int().positive(),
    }),
    z.object({ fileId: z.uuid(), kind: z.literal('POLYGRAPH') }),
  ])
  .meta({
    id: 'FileComplete',
    description:
      'A CV or attachment answers with its version number; a photo answers with the new candidate card version it was linked at; a polygraph conclusion answers with its id only.',
  });

export const photoRemoveQuerySchema = z
  .object({ expectedVersion: z.coerce.number().int().positive() })
  .meta({
    id: 'CandidatePhotoRemoveQuery',
    description: 'The candidate card version the removal is checked against.',
  });
export type PhotoRemoveQuery = z.output<typeof photoRemoveQuerySchema>;

export const fileUrlQuerySchema = z
  .object({
    disposition: z.enum(['inline', 'attachment']).default('attachment'),
  })
  .meta({
    id: 'FileUrlQuery',
    description:
      '`inline` is honoured for PDF only; every other type is always downloaded.',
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

const fileEntry = {
  fileId: z.uuid(),
  mime: z.string(),
  size: z.int().nonnegative(),
  filename: z.string().max(200),
  previewable: z.boolean(),
  createdAt: z.iso.datetime(),
};

export const candidateFileRemoveParamsSchema = z.object({
  candidateId: uuid,
  fileId: uuid,
});

export const candidateFilesSchema = z
  .object({
    canUpload: z.boolean().meta({
      description:
        'The caller may upload a CV or an attachment for this candidate (`candidate.file.upload` in scope).',
    }),
    cvVersions: z
      .array(z.object({ ...fileEntry, version: z.int().positive() }))
      .max(200)
      .meta({
        description:
          'Ready CV versions, current (highest version) first; never removed. No URL: one is minted per file by `GET /files/{fileId}/url`.',
      }),
    attachments: z
      .array(
        z.object({
          ...fileEntry,
          canRemove: z.boolean().meta({
            description:
              'The caller uploaded it, or is a Head Recruiter of the vertical or an Admin.',
          }),
        }),
      )
      .max(ATTACHMENT_LIMIT)
      .meta({
        description:
          'At most 200 ready attachments that are not removed, newest first. No URL and no storage key.',
      }),
  })
  .meta({ id: 'CandidateFiles' });
export type CandidateFiles = z.output<typeof candidateFilesSchema>;
