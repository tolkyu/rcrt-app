import { z } from 'zod';
import { BUILTIN_ROLE_CODES } from '../../server/authz/types';
import { roleAssignmentInputSchema, roleAssignmentsSchema } from './auth';
import { timeIdCursorSchema } from './cursor';
import { emailAddressSchema } from './email';
import {
  GLOBAL_VERTICAL,
  USER_EVENTS_PAGE,
  USER_MFA_STATES,
  USER_PROFILE_FIELDS,
  USER_SEARCH_MAX,
  USER_SEARCH_MIN,
  USER_STATUSES,
  USERS_PAGE,
} from '../user-constants';
export {
  GLOBAL_VERTICAL,
  USER_EVENTS_PAGE,
  USER_MFA_STATES,
  USER_SEARCH_MAX,
  USER_SEARCH_MIN,
  USER_STATUSES,
  USERS_PAGE,
  type UserStatus,
} from '../user-constants';

export const userCursorSchema = z.uuid();

const oneOrMany = <T extends z.ZodType>(item: T) =>
  z.union([item, z.array(item).max(10)]).optional();

export const userListQuerySchema = z
  .object({
    q: z.string().trim().min(USER_SEARCH_MIN).max(USER_SEARCH_MAX).optional(),
    status: oneOrMany(z.enum(USER_STATUSES)),
    role: oneOrMany(z.enum(BUILTIN_ROLE_CODES)),
    vertical: oneOrMany(z.union([z.uuid(), z.literal(GLOBAL_VERTICAL)])),
    cursor: userCursorSchema
      .optional()
      .meta({ description: 'Opaque `nextCursor` from the previous page.' }),
    limit: z.coerce.number().int().min(1).max(100).default(USERS_PAGE),
  })
  .strict();
export type UserListQuery = z.input<typeof userListQuerySchema>;

const verticalRefSchema = z.object({ id: z.uuid(), name: z.string() });
const roleViewSchema = z.object({
  role: z.string(),
  vertical: verticalRefSchema.nullable(),
});
const userMfaSchema = z.object({
  state: z.enum(USER_MFA_STATES),
  factors: z.number().int().nonnegative(),
  lockedUntil: z.iso.datetime().nullable(),
});

export const userListItemSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.string(),
    status: z.enum(USER_STATUSES),
    inviteExpiresAt: z.iso.datetime().nullable(),
    roles: z.array(roleViewSchema),
    mfa: userMfaSchema,
    lastLoginAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'UserListItem' });
export type UserListItem = z.infer<typeof userListItemSchema>;

export const userPageSchema = z
  .object({
    items: z.array(userListItemSchema),
    total: z.number().int().nonnegative().nullable().meta({
      description:
        'Matching users on the first page; null on cursor pages (unchanged filters, no recount).',
    }),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'UserPage' });
export type UserPage = z.infer<typeof userPageSchema>;

export const userParamsSchema = z
  .object({
    userId: z.string().max(64).meta({ description: 'User id (uuid).' }),
  })
  .strict();

const personSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});

export const userDetailSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.string(),
    status: z.enum(USER_STATUSES),
    createdAt: z.iso.datetime(),
    activatedAt: z.iso.datetime().nullable(),
    deactivatedAt: z.iso.datetime().nullable(),
    lastLoginAt: z.iso.datetime().nullable(),
    roles: z.array(roleViewSchema),
    teamLeadPriorities: z
      .array(
        z.object({
          vertical: verticalRefSchema,
          priority: z.number().int().nonnegative().nullable(),
        }),
      )
      .meta({
        description:
          'One row per TEAM_LEAD vertical (priority null = not set); empty without `settings.priorities.manage`.',
      }),
    invitation: z
      .object({
        sentAt: z.iso.datetime(),
        expiresAt: z.iso.datetime(),
        resendCount: z.number().int().nonnegative(),
        revokedAt: z.iso.datetime().nullable(),
        revokedBy: personSchema.nullable(),
      })
      .nullable()
      .meta({
        description:
          'Latest invite for `INVITED`, `INVITE_EXPIRED` and `REVOKED`; null otherwise.',
      }),
    mfa: userMfaSchema,
    invitedBy: personSchema.nullable().meta({
      description: 'Sender of the latest invitation.',
    }),
    inviteRight: z
      .object({
        enabled: z.boolean(),
        pendingCount: z.number().int().nonnegative(),
        pendingRoles: z.array(
          z.array(
            z.object({ role: z.string(), verticalId: z.uuid().nullable() }),
          ),
        ),
        pairs: z.array(
          z.object({
            role: z.string(),
            vertical: verticalRefSchema,
            pendingCount: z.number().int().nonnegative(),
          }),
        ),
      })
      .nullable()
      .meta({
        description:
          'Invite right of an active Head; null when the user cannot hold it.',
      }),
    mfaRequired: z.boolean(),
    lastActiveAdmin: z.boolean().meta({
      description:
        'True when this user is the only active Admin: the ADMIN role cannot be removed (D45).',
    }),
    version: z.number().int().positive().meta({
      description:
        'Optimistic-concurrency version; send back as `expectedVersion` (ADR-006).',
    }),
  })
  .meta({ id: 'UserDetail' });
export type UserDetail = z.infer<typeof userDetailSchema>;

export const userEventsQuerySchema = z
  .object({
    cursor: timeIdCursorSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(USER_EVENTS_PAGE),
  })
  .strict();
export type UserEventsQuery = z.input<typeof userEventsQuerySchema>;

export const userEventSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    occurredAt: z.iso.datetime(),
    actorKind: z.enum(['USER', 'SYSTEM', 'ADMIN_FORCE']),
    actor: personSchema.nullable(),
    roles: z
      .array(
        roleViewSchema.extend({
          vertical: z
            .object({ id: z.uuid(), name: z.string().nullable() })
            .nullable(),
        }),
      )
      .nullable()
      .meta({
        description: 'Roles invited with, assigned, removed or restored.',
      }),
    fields: z.array(z.enum(USER_PROFILE_FIELDS)).nullable().meta({
      description: 'Changed profile fields; values are never exposed.',
    }),
    priorityChange: z
      .object({
        vertical: z.object({ id: z.uuid(), name: z.string().nullable() }),
        old: z.number().int().nonnegative().nullable(),
        new: z.number().int().nonnegative().nullable(),
      })
      .nullable()
      .meta({
        description:
          'Team Lead priority old → new in one vertical (null = not set, D47, D73).',
      }),
  })
  .meta({ id: 'UserEvent' });
export type UserEvent = z.infer<typeof userEventSchema>;

export const userEventPageSchema = z
  .object({
    items: z.array(userEventSchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'UserEventPage' });
export type UserEventPage = z.infer<typeof userEventPageSchema>;

export const updateInviteRightSchema = z
  .object({
    enabled: z.boolean(),
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type UpdateInviteRightInput = z.input<typeof updateInviteRightSchema>;

export const inviteRightUpdatedSchema = z
  .object({
    version: z.number().int().positive(),
    enabled: z.boolean(),
    revokedInvitations: z.number().int().nonnegative(),
  })
  .strict()
  .meta({ id: 'InviteRightUpdated' });
export type InviteRightUpdated = z.infer<typeof inviteRightUpdatedSchema>;

export const userInviteActionSchema = z.object({}).strict();

export const userInviteSentSchema = z
  .object({
    inviteId: z.uuid(),
    expiresAt: z.iso.datetime(),
    delivered: z.boolean().meta({
      description: 'False when the email provider refused the message.',
    }),
  })
  .strict()
  .meta({ id: 'UserInviteSent' });
export type UserInviteSent = z.infer<typeof userInviteSentSchema>;

export const userEmailChangedSchema = z
  .object({
    ...userInviteSentSchema.shape,
    version: z.number().int().positive(),
  })
  .strict()
  .meta({ id: 'UserEmailChanged' });

export const userInviteRevokedSchema = z
  .object({ inviteId: z.uuid(), revokedAt: z.iso.datetime() })
  .strict()
  .meta({ id: 'UserInviteRevoked' });
export type UserInviteRevoked = z.infer<typeof userInviteRevokedSchema>;

export const changeUserEmailSchema = z
  .object({
    email: emailAddressSchema,
    expectedVersion: z.number().int().positive(),
  })
  .strict()
  .meta({ id: 'ChangeUserEmail' });
export type ChangeUserEmailInput = z.input<typeof changeUserEmailSchema>;

export const updateUserRolesSchema = z
  .object({
    roles: roleAssignmentsSchema,
    expectedVersion: z.number().int().positive(),
  })
  .strict()
  .meta({ id: 'UpdateUserRoles' });
export type UpdateUserRolesInput = z.input<typeof updateUserRolesSchema>;

export const userRolesUpdatedSchema = z
  .object({
    version: z.number().int().positive(),
    added: z.array(roleAssignmentInputSchema),
    removed: z.array(roleAssignmentInputSchema),
  })
  .strict()
  .meta({ id: 'UserRolesUpdated' });
export type UserRolesUpdated = z.infer<typeof userRolesUpdatedSchema>;

export const deactivateUserSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .meta({ id: 'DeactivateUser' });
export type DeactivateUserInput = z.input<typeof deactivateUserSchema>;

export const reactivateUserSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    roles: roleAssignmentsSchema,
  })
  .strict()
  .meta({ id: 'ReactivateUser' });
export type ReactivateUserInput = z.input<typeof reactivateUserSchema>;

export const userActivationUpdatedSchema = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(['ACTIVE', 'DEACTIVATED']),
  })
  .strict()
  .meta({ id: 'UserActivationUpdated' });
export type UserActivationUpdated = z.infer<typeof userActivationUpdatedSchema>;
