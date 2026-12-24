import { z } from 'zod';

export const OWN_INVITES_PAGE = 25;
export const OWN_INVITE_STATUSES = [
  'INVITED',
  'INVITE_EXPIRED',
  'ACCEPTED',
  'REVOKED',
] as const;

export const ownInviteQuerySchema = z
  .object({
    cursor: z
      .uuid()
      .optional()
      .meta({ description: 'Opaque `nextCursor` from the previous page.' }),
    limit: z.coerce.number().int().min(1).max(50).default(OWN_INVITES_PAGE),
  })
  .strict();
export type OwnInviteQuery = z.input<typeof ownInviteQuerySchema>;

export const ownInviteSchema = z
  .object({
    userId: z.uuid(),
    fullName: z.string(),
    email: z.string(),
    status: z.enum(OWN_INVITE_STATUSES),
    roles: z.array(
      z.object({
        role: z.string(),
        vertical: z.object({ id: z.uuid(), name: z.string() }).nullable(),
      }),
    ),
    sentAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    actions: z.object({
      resend: z.boolean(),
      revoke: z.boolean(),
      reinvite: z.boolean(),
    }),
    managedByAdmin: z.boolean(),
  })
  .meta({ id: 'OwnInvite' });

export const ownInvitePageSchema = z
  .object({
    items: z.array(ownInviteSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'OwnInvitePage' });
export type OwnInvitePage = z.infer<typeof ownInvitePageSchema>;
