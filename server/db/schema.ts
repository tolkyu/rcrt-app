import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  foreignKey,
  index,
  inet,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '../../lib/candidate-options';
import {
  BONUS_AMOUNT_MAX_MINOR,
  BONUS_CHANGE_MODES,
  BONUS_CHANGE_STATUSES,
  BONUS_PART_KINDS,
  BONUS_PART_STATES,
  BONUS_REASON_MAX,
  BONUS_SCHEMES,
} from '../../lib/bonus-options';
import {
  COMMENT_BODY_MAX,
  PRIVATE_NOTE_BODY_MAX,
} from '../../lib/comment-options';
import {
  DELIVERY_ATTEMPTS_MAX,
  DELIVERY_RECIPIENT_KINDS,
  DELIVERY_STATUSES,
  type DeliveryParams,
  INTERVIEW_DURATION_DEFAULT,
  INTERVIEW_DURATION_MAX,
  INTERVIEW_DURATION_MIN,
  INTERVIEW_KINDS,
  INTERVIEW_RESULTS,
  INTERVIEW_STATUSES,
  MEET_URL_PATTERN,
  RESCHEDULE_CLOSED_REASONS,
  RESCHEDULE_SLOTS_MAX,
  RESCHEDULE_SLOTS_MIN,
  RESCHEDULE_STATUSES,
} from '../../lib/interview-options';
import {
  OFFER_ADDITIONAL_TERMS_MAX,
  OFFER_COMMENT_MAX,
  OFFER_GROSS_NET,
  OFFER_PAY_PERIODS,
  OFFER_PROBATION_DAYS_MAX,
  OFFER_PROBATION_DAYS_MIN,
  OFFER_STATUSES,
  OFFER_SUPERSEDED_CAUSES,
} from '../../lib/offer-options';
import {
  POLYGRAPH_OUTCOMES,
  POLYGRAPH_STATUSES,
} from '../../lib/polygraph-options';
import { VACANCY_SALARY_CURRENCIES } from '../../lib/vacancy-options';

export const app = pgSchema('app');
const instant = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'date' });
const timestamps = () => ({
  createdAt: instant('created_at').notNull().defaultNow(),
  updatedAt: instant('updated_at').notNull().defaultNow(),
});
const version = () => integer('version').notNull().default(1);
const sqlList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(','));
const bonusAmountRule = (column: AnyPgColumn) =>
  sql`${column} > 0 and ${column} % 100 = 0 and ${column} <= ${sql.raw(String(BONUS_AMOUNT_MAX_MINOR))}`;
const bytes = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});
export const roleCodes = [
  'ADMIN',
  'HEAD_RECRUITER',
  'RECRUITER',
  'HEAD_HR',
  'HR',
  'TEAM_LEAD',
  'FINANCE',
] as const;
export const actorKinds = ['USER', 'SYSTEM', 'ADMIN_FORCE'] as const;

export const vertical = app.table(
  'vertical',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    vacancyApprovalEnabled: boolean('vacancy_approval_enabled')
      .notNull()
      .default(false),
    autoRoutingEnabled: boolean('auto_routing_enabled').notNull().default(true),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('vertical_name_uq').on(sql`lower(${t.name})`),
    check('vertical_name_chk', sql`length(trim(${t.name})) > 0`),
    check('vertical_version_chk', sql`${t.version} > 0`),
  ],
);

export const appUser = app.table(
  'app_user',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authUserId: uuid('auth_user_id').unique('app_user_auth_user_id_uq'),
    email: text('email').notNull().unique('app_user_email_uq'),
    fullName: text('full_name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    activatedAt: instant('activated_at'),
    deactivatedAt: instant('deactivated_at'),
    deactivatedBy: uuid('deactivated_by').references(
      (): AnyPgColumn => appUser.id,
      { onDelete: 'restrict' },
    ),
    timezone: text('timezone').notNull().default('Europe/Kyiv'),
    lastLoginAt: instant('last_login_at'),
    mfaLockedUntil: instant('mfa_locked_until'),
    inviteRightGrantedAt: instant('invite_right_granted_at'),
    inviteRightGrantedBy: uuid('invite_right_granted_by').references(
      (): AnyPgColumn => appUser.id,
      { onDelete: 'restrict' },
    ),
    createdBy: uuid('created_by').references((): AnyPgColumn => appUser.id, {
      onDelete: 'restrict',
    }),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    check(
      'app_user_email_chk',
      sql`${t.email} = lower(trim(${t.email})) AND ${t.email} ~ '^[^[:space:]@]+@[^[:space:]@]+$'`,
    ),
    check(
      'app_user_active_chk',
      sql`${t.isActive} = (${t.deactivatedAt} IS NULL)`,
    ),
    check(
      'app_user_deactivated_by_chk',
      sql`${t.deactivatedBy} IS NULL OR ${t.deactivatedAt} IS NOT NULL`,
    ),
    check('app_user_name_chk', sql`length(trim(${t.fullName})) > 0`),
    check('app_user_version_chk', sql`${t.version} > 0`),
    check(
      'app_user_invite_right_chk',
      sql`(${t.inviteRightGrantedAt} IS NULL) = (${t.inviteRightGrantedBy} IS NULL)`,
    ),
    index('app_user_list_idx').on(
      sql`(NOT ${t.isActive})`,
      sql`${t.fullName} COLLATE "uk-UA-x-icu"`,
      t.id,
    ),
  ],
);

export const userRole = app.table(
  'user_role',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    verticalId: uuid('vertical_id').references(() => vertical.id, {
      onDelete: 'restrict',
    }),
    createdAt: instant('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
  },
  (t) => [
    unique('user_role_uq')
      .on(t.userId, t.role, t.verticalId)
      .nullsNotDistinct(),
    index('user_role_team_lead_idx')
      .on(t.verticalId, t.userId)
      .where(sql`${t.role} = 'TEAM_LEAD'`),
    check(
      'user_role_scope_chk',
      sql`(${t.role} IN ('ADMIN','FINANCE') AND ${t.verticalId} IS NULL) OR (${t.role} IN ('HEAD_RECRUITER','RECRUITER','HEAD_HR','HR','TEAM_LEAD') AND ${t.verticalId} IS NOT NULL) OR ${t.role} ~ '^custom:[a-z0-9_]+$'`,
    ),
  ],
);

export const userInvite = app.table(
  'user_invite',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    tokenHash: bytes('token_hash')
      .notNull()
      .unique('user_invite_token_hash_uq'),
    roles: jsonb('roles')
      .$type<{ role: string; verticalId: string | null }[]>()
      .notNull(),
    status: text('status', { enum: ['PENDING', 'ACCEPTED', 'REVOKED'] })
      .notNull()
      .default('PENDING'),
    sentAt: instant('sent_at').notNull(),
    expiresAt: instant('expires_at').notNull(),
    resendCount: smallint('resend_count').notNull().default(0),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    delegated: boolean('delegated').notNull().default(false),
    acceptedAt: instant('accepted_at'),
    revokedAt: instant('revoked_at'),
    revokedBy: uuid('revoked_by').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    createdAt: instant('created_at').notNull().defaultNow(),
    version: version(),
  },
  (t) => [
    uniqueIndex('user_invite_pending_uq')
      .on(t.userId)
      .where(sql`${t.status} = 'PENDING'`),
    index('user_invite_latest_idx').on(
      t.userId,
      sql`(${t.status} = 'PENDING') DESC`,
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    check('user_invite_hash_chk', sql`octet_length(${t.tokenHash}) = 32`),
    check(
      'user_invite_roles_chk',
      sql`jsonb_typeof(${t.roles}) = 'array' AND jsonb_array_length(${t.roles}) > 0`,
    ),
    check(
      'user_invite_expiry_chk',
      sql`${t.expiresAt} = ${t.sentAt} + interval '72 hours'`,
    ),
    check('user_invite_resend_chk', sql`${t.resendCount} >= 0`),
    check(
      'user_invite_status_chk',
      sql`(${t.status} = 'PENDING' AND ${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NULL AND ${t.revokedBy} IS NULL) OR (${t.status} = 'ACCEPTED' AND ${t.acceptedAt} IS NOT NULL AND ${t.revokedAt} IS NULL AND ${t.revokedBy} IS NULL) OR (${t.status} = 'REVOKED' AND ${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NOT NULL AND ${t.revokedBy} IS NOT NULL)`,
    ),
    check('user_invite_version_chk', sql`${t.version} > 0`),
  ],
);

export const teamLeadPriority = app.table(
  'team_lead_priority',
  {
    verticalId: uuid('vertical_id')
      .notNull()
      .references(() => vertical.id, { onDelete: 'restrict' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    priority: smallint('priority').notNull(),
    updatedAt: instant('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    version: version(),
  },
  (t) => [
    primaryKey({ columns: [t.verticalId, t.userId] }),
    check(
      'team_lead_priority_priority_chk',
      sql`${t.priority} BETWEEN 0 AND 99`,
    ),
    check('team_lead_priority_version_chk', sql`${t.version} > 0`),
  ],
);

export const appSetting = app.table(
  'app_setting',
  {
    id: smallint('id').primaryKey().default(1),
    offerValidityDays: smallint('offer_validity_days').notNull().default(5),
    routingRejectionCooldownDays: smallint('routing_rejection_cooldown_days')
      .notNull()
      .default(180),
    sourcingOwnershipWindowDays: smallint('sourcing_ownership_window_days')
      .notNull()
      .default(180),
    retentionRejectedMonths: smallint('retention_rejected_months'),
    bonusLaunchedAt: instant('bonus_launched_at'),
    bonusLaunchXid: bigint('bonus_launch_xid', { mode: 'bigint' }),
    updatedAt: instant('updated_at').notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    version: version(),
  },
  (t) => [
    check('app_setting_singleton_chk', sql`${t.id} = 1`),
    check(
      'app_setting_days_chk',
      sql`${t.offerValidityDays} > 0 AND ${t.routingRejectionCooldownDays} >= 0 AND ${t.sourcingOwnershipWindowDays} > 0 AND (${t.retentionRejectedMonths} IS NULL OR ${t.retentionRejectedMonths} > 0)`,
    ),
    check('app_setting_version_chk', sql`${t.version} > 0`),
  ],
);

export const savedFilter = app.table(
  'saved_filter',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    screen: text('screen', { enum: ['DASHBOARD'] })
      .notNull()
      .default('DASHBOARD'),
    name: text('name').notNull(),
    filters: jsonb('filters').$type<Record<string, unknown>>().notNull(),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('saved_filter_name_uq').on(
      t.userId,
      t.screen,
      sql`lower(${t.name})`,
    ),
    check('saved_filter_screen_chk', sql`${t.screen} = 'DASHBOARD'`),
    check(
      'saved_filter_filters_chk',
      sql`jsonb_typeof(${t.filters}) = 'object'`,
    ),
    check('saved_filter_name_chk', sql`length(trim(${t.name})) > 0`),
    check('saved_filter_version_chk', sql`${t.version} > 0`),
  ],
);

export const entityEvent = app.table(
  'entity_event',
  {
    id: bigint('id', { mode: 'bigint' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    occurredAt: instant('occurred_at').notNull(),
    actorId: uuid('actor_id').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    actorKind: text('actor_kind', { enum: actorKinds }).notNull(),
    type: text('type').notNull(),
    verticalId: uuid('vertical_id').references(() => vertical.id, {
      onDelete: 'restrict',
    }),
    vacancyId: uuid('vacancy_id').references(() => vacancy.id, {
      onDelete: 'restrict',
    }),
    candidateId: uuid('candidate_id').references(
      (): AnyPgColumn => candidate.id,
      { onDelete: 'restrict' },
    ),
    applicationId: uuid('application_id').references(
      (): AnyPgColumn => application.id,
      { onDelete: 'restrict' },
    ),
    subjectType: text('subject_type').notNull(),
    subjectId: text('subject_id').notNull(),
    payload: jsonb('payload')
      .$type<Record<string, unknown> & { v: number }>()
      .notNull(),
    sensitivity: text('sensitivity', {
      enum: ['GENERAL', 'SALARY', 'POLYGRAPH', 'BONUS'],
    })
      .notNull()
      .default('GENERAL'),
    requestId: uuid('request_id'),
  },
  (t) => [
    check('entity_event_type_chk', sql`${t.type} ~ '^[a-z_]+[.][a-z_]+$'`),
    check(
      'entity_event_actor_chk',
      sql`${t.actorKind} IN ('USER','SYSTEM','ADMIN_FORCE') AND ((${t.actorKind} = 'SYSTEM') = (${t.actorId} IS NULL))`,
    ),
    check(
      'entity_event_payload_chk',
      sql`jsonb_typeof(${t.payload}) = 'object' AND ${t.payload} ? 'v' AND jsonb_typeof(${t.payload}->'v') = 'number'`,
    ),
    check(
      'entity_event_sensitivity_chk',
      sql`${t.sensitivity} IN ('GENERAL','SALARY','POLYGRAPH','BONUS')`,
    ),
    index('entity_event_candidate_idx')
      .on(
        t.candidateId,
        t.occurredAt.desc().nullsFirst(),
        t.id.desc().nullsFirst(),
      )
      .where(sql`${t.candidateId} IS NOT NULL`),
    index('entity_event_vacancy_idx')
      .on(
        t.vacancyId,
        t.occurredAt.desc().nullsFirst(),
        t.id.desc().nullsFirst(),
      )
      .where(sql`${t.vacancyId} IS NOT NULL`),
    index('entity_event_application_idx')
      .on(
        t.applicationId,
        t.occurredAt.desc().nullsFirst(),
        t.id.desc().nullsFirst(),
      )
      .where(sql`${t.applicationId} IS NOT NULL`),
    index('statistics_owner_history_idx')
      .on(t.applicationId, t.occurredAt, t.id)
      .where(sql`${t.type} = 'application.owner_reassigned'`),
    index('entity_event_type_idx').on(t.type, t.occurredAt),
    index('entity_event_subject_idx').on(
      t.subjectType,
      t.subjectId,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
  ],
);

export const entityEventPii = app.table(
  'entity_event_pii',
  {
    eventId: bigint('event_id', { mode: 'bigint' })
      .primaryKey()
      .references(() => entityEvent.id, { onDelete: 'restrict' }),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    check('entity_event_pii_data_chk', sql`jsonb_typeof(${t.data}) = 'object'`),
  ],
);

export const auditLog = app.table(
  'audit_log',
  {
    id: bigint('id', { mode: 'bigint' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    occurredAt: instant('occurred_at').notNull(),
    actorId: uuid('actor_id').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    actorKind: text('actor_kind', { enum: actorKinds }).notNull(),
    action: text('action').notNull(),
    result: text('result', { enum: ['SUCCESS', 'DENIED'] })
      .notNull()
      .default('SUCCESS'),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    candidateId: uuid('candidate_id').references(
      (): AnyPgColumn => candidate.id,
      { onDelete: 'restrict' },
    ),
    before: jsonb('before'),
    after: jsonb('after'),
    details: jsonb('details'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    requestId: uuid('request_id'),
  },
  (t) => [
    check('audit_log_action_chk', sql`${t.action} ~ '^[a-z_]+[.][a-z_]+$'`),
    check(
      'audit_log_actor_chk',
      sql`${t.actorKind} IN ('USER','SYSTEM','ADMIN_FORCE') AND ((${t.actorKind} = 'SYSTEM') = (${t.actorId} IS NULL))`,
    ),
    check('audit_log_result_chk', sql`${t.result} IN ('SUCCESS','DENIED')`),
    index('audit_log_occurred_idx').on(
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_actor_idx').on(
      t.actorId,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_action_idx').on(
      t.action,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_result_idx').on(
      t.result,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_entity_type_idx').on(
      t.entityType,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_entity_idx').on(
      t.entityType,
      t.entityId,
      t.occurredAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('audit_log_candidate_idx')
      .on(t.candidateId)
      .where(sql`${t.candidateId} IS NOT NULL`),
  ],
);

export const fileObject = app.table(
  'file_object',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bucket: text('bucket', {
      enum: ['cv', 'polygraph', 'offer', 'attachment', 'photo'],
    }).notNull(),
    storageKey: text('storage_key')
      .notNull()
      .unique('file_object_storage_key_uq'),
    verticalId: uuid('vertical_id')
      .notNull()
      .references(() => vertical.id, { onDelete: 'restrict' }),
    ownerType: text('owner_type', {
      enum: ['candidate', 'polygraph', 'offer'],
    }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    status: text('status', { enum: ['PENDING', 'READY', 'REJECTED', 'PURGED'] })
      .notNull()
      .default('PENDING'),
    originalFilename: text('original_filename'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'bigint' }).notNull(),
    sha256: bytes('sha256'),
    etag: text('etag'),
    expectedVersion: integer('expected_version'),
    scanStatus: text('scan_status', { enum: ['NOT_SCANNED'] })
      .notNull()
      .default('NOT_SCANNED'),
    uploadedBy: uuid('uploaded_by').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    createdAt: instant('created_at').notNull().defaultNow(),
    completedAt: instant('completed_at'),
    purgedAt: instant('purged_at'),
    storageDeletedAt: instant('storage_deleted_at'),
    version: version(),
  },
  (t) => [
    check(
      'file_object_bucket_chk',
      sql`${t.bucket} IN ('cv','polygraph','offer','attachment','photo')`,
    ),
    check(
      'file_object_scan_status_chk',
      sql`${t.scanStatus} IN ('NOT_SCANNED')`,
    ),
    check(
      'file_object_size_chk',
      sql`${t.sizeBytes} > 0 AND ${t.sizeBytes} <= CASE ${t.bucket} WHEN 'polygraph' THEN 15728640 WHEN 'offer' THEN 5242880 WHEN 'cv' THEN 10485760 WHEN 'attachment' THEN 10485760 WHEN 'photo' THEN 2097152 ELSE 0 END`,
    ),
    check(
      'file_object_mime_chk',
      sql`(${t.bucket} IN ('polygraph','offer') AND ${t.mimeType} = 'application/pdf') OR (${t.bucket} IN ('cv','attachment') AND ${t.mimeType} IN ('application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document')) OR (${t.bucket} = 'attachment' AND ${t.mimeType} IN ('image/png','image/jpeg')) OR (${t.bucket} = 'photo' AND ${t.mimeType} IN ('image/jpeg','image/png','image/webp'))`,
    ),
    check(
      'file_object_expected_version_chk',
      sql`${t.expectedVersion} IS NULL OR (${t.bucket} = 'photo' AND ${t.expectedVersion} > 0)`,
    ),
    check(
      'file_object_status_chk',
      sql`${t.status} IN ('PENDING','READY','REJECTED','PURGED') AND (${t.status} <> 'READY' OR ${t.completedAt} IS NOT NULL) AND (${t.status} <> 'PURGED' OR (${t.originalFilename} IS NULL AND ${t.sha256} IS NULL AND ${t.etag} IS NULL AND ${t.purgedAt} IS NOT NULL))`,
    ),
    check(
      'file_object_owner_chk',
      sql`${t.ownerType} IN ('candidate','polygraph','offer') AND (${t.bucket} = 'offer' OR ${t.uploadedBy} IS NOT NULL)`,
    ),
    check(
      'file_object_key_chk',
      sql`${t.storageKey} = ${t.verticalId}::text || '/' || ${t.id}::text`,
    ),
    check(
      'file_object_hash_chk',
      sql`${t.sha256} IS NULL OR octet_length(${t.sha256}) = 32`,
    ),
    check('file_object_version_chk', sql`${t.version} > 0`),
    index('file_object_cleanup_idx')
      .on(t.status, t.createdAt)
      .where(
        sql`${t.status} = 'PENDING' OR (${t.status} IN ('PURGED','REJECTED') AND ${t.storageDeletedAt} IS NULL)`,
      ),
  ],
);

export const changeFeed = app.table(
  'change_feed',
  {
    id: bigint('id', { mode: 'bigint' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    createdAt: instant('created_at').notNull().defaultNow(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    verticalId: uuid('vertical_id').references(() => vertical.id, {
      onDelete: 'restrict',
    }),
    userId: uuid('user_id').references(() => appUser.id, {
      onDelete: 'restrict',
    }),
    kind: text('kind').notNull(),
    mutationId: uuid('mutation_id'),
  },
  (t) => [
    check(
      'change_feed_topic_chk',
      sql`num_nonnulls(${t.verticalId}, ${t.userId}) = 1`,
    ),
    index('change_feed_created_idx').on(t.createdAt),
  ],
);

export const jobRun = app.table(
  'job_run',
  {
    id: bigint('id', { mode: 'bigint' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    jobName: text('job_name').notNull(),
    runKey: text('run_key').notNull(),
    status: text('status', { enum: ['RUNNING', 'SUCCEEDED', 'FAILED'] })
      .notNull()
      .default('RUNNING'),
    leaseUntil: instant('lease_until').notNull(),
    attempt: smallint('attempt').notNull().default(1),
    startedAt: instant('started_at').notNull(),
    finishedAt: instant('finished_at'),
    stats: jsonb('stats').notNull().default({}),
    errorCode: text('error_code'),
  },
  (t) => [
    unique('job_run_key_uq').on(t.jobName, t.runKey),
    check(
      'job_run_status_chk',
      sql`${t.status} IN ('RUNNING','SUCCEEDED','FAILED') AND ((${t.status} = 'RUNNING') = (${t.finishedAt} IS NULL))`,
    ),
    check('job_run_attempt_chk', sql`${t.attempt} > 0`),
    check('job_run_stats_chk', sql`jsonb_typeof(${t.stats}) = 'object'`),
  ],
);

export const rateLimitBucket = app.table(
  'rate_limit_bucket',
  {
    key: text('key').notNull(),
    windowStart: instant('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.windowStart] }),
    check('rate_limit_bucket_count_chk', sql`${t.count} >= 0`),
    index('rate_limit_bucket_window_idx').on(t.windowStart),
  ],
);

export const userSession = app.table(
  'user_session',
  {
    sessionId: uuid('session_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUser.id, { onDelete: 'restrict' }),
    method: text('method', {
      enum: ['MAGIC_LINK', 'GOOGLE', 'INVITE', 'DEV'],
    }).notNull(),
    startedAt: instant('started_at').notNull(),
    lastSeenAt: instant('last_seen_at').notNull(),
    endedAt: instant('ended_at'),
    endReason: text('end_reason', {
      enum: ['LOGOUT', 'IDLE', 'ABSOLUTE', 'DEACTIVATED', 'USER', 'MFA_RESET'],
    }),
    mfaVerifiedAt: instant('mfa_verified_at'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    index('user_session_user_open_idx')
      .on(t.userId, t.lastSeenAt.desc().nullsFirst())
      .where(sql`${t.endedAt} IS NULL`),
    check(
      'user_session_method_chk',
      sql`${t.method} IN ('MAGIC_LINK','GOOGLE','INVITE','DEV')`,
    ),
    check(
      'user_session_end_chk',
      sql`(${t.endedAt} IS NULL) = (${t.endReason} IS NULL)`,
    ),
    check(
      'user_session_reason_chk',
      sql`${t.endReason} IS NULL OR ${t.endReason} IN ('LOGOUT','IDLE','ABSOLUTE','DEACTIVATED','USER','MFA_RESET')`,
    ),
    check('user_session_time_chk', sql`${t.lastSeenAt} >= ${t.startedAt}`),
  ],
);

export const position = app
  .table(
    'position',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      verticalId: uuid('vertical_id')
        .notNull()
        .references(() => vertical.id, { onDelete: 'restrict' }),
      name: text('name').notNull(),
      nameKey: text('name_key').notNull(),
      isActive: boolean('is_active').notNull().default(true),
      version: version(),
      bonusAmountMinor: bigint('bonus_amount_minor', { mode: 'bigint' }),
      bonusScheme: text('bonus_scheme', { enum: BONUS_SCHEMES }),
      createdBy: uuid('created_by')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
      ...timestamps(),
    },
    (t) => [
      unique('position_id_vertical_uq').on(t.id, t.verticalId),
      check('position_bonus_amount_chk', bonusAmountRule(t.bonusAmountMinor)),
      check(
        'position_bonus_scheme_chk',
        sql`${t.bonusScheme} IN (${sqlList(BONUS_SCHEMES)})`,
      ),
      check(
        'position_bonus_scheme_required_chk',
        sql`${t.bonusAmountMinor} is null or ${t.bonusScheme} is not null`,
      ),
      uniqueIndex('position_name_uq').on(t.verticalId, t.nameKey),
      check('position_name_chk', sql`length(trim(${t.name})) > 0`),
      check('position_version_chk', sql`${t.version} > 0`),
    ],
  )
  .enableRLS();

export const vacancy = app
  .table(
    'vacancy',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      publicNo: bigint('public_no', { mode: 'bigint' })
        .notNull()
        .generatedAlwaysAsIdentity(),
      verticalId: uuid('vertical_id')
        .notNull()
        .references(() => vertical.id, { onDelete: 'restrict' }),
      positionId: uuid('position_id'),
      title: text('title').notNull(),
      teamLeadId: uuid('team_lead_id').references(() => appUser.id, {
        onDelete: 'restrict',
      }),
      clonedFromVacancyId: uuid('cloned_from_vacancy_id'),
      recruiterInitiated: boolean('recruiter_initiated')
        .notNull()
        .default(false),
      status: text('status', {
        enum: ['DRAFT', 'OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'],
      })
        .notNull()
        .default('OPEN'),
      headcount: smallint('headcount').notNull().default(1),
      seniority: text('seniority'),
      workFormat: text('work_format', { enum: ['REMOTE', 'OFFICE', 'HYBRID'] }),
      employmentType: text('employment_type'),
      location: text('location'),
      salaryMinMinor: bigint('salary_min_minor', { mode: 'bigint' }),
      salaryMaxMinor: bigint('salary_max_minor', { mode: 'bigint' }),
      salaryCurrency: char('salary_currency', { length: 3 }),
      priorityFlag: text('priority_flag', { enum: ['NORMAL', 'URGENT'] })
        .notNull()
        .default('NORMAL'),
      probationDays: smallint('probation_days').notNull().default(90),
      source: text('source', { enum: ['APP', 'TELEGRAM_BOT'] })
        .notNull()
        .default('APP'),
      descriptionDoc: jsonb('description_doc'),
      requirementsDoc: jsonb('requirements_doc'),
      openedAt: instant('opened_at'),
      closedAt: instant('closed_at'),
      cancelledAt: instant('cancelled_at'),
      createdBy: uuid('created_by')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
      deletedAt: instant('deleted_at'),
      deletedBy: uuid('deleted_by').references(() => appUser.id, {
        onDelete: 'restrict',
      }),
      deleteReason: text('delete_reason'),
      tlPriorityOverride: smallint('tl_priority_override'),
      bonusOverride: boolean('bonus_override').notNull().default(false),
      bonusAmountMinor: bigint('bonus_amount_minor', { mode: 'bigint' }),
      version: version(),
      ...timestamps(),
    },
    (t) => [
      unique('vacancy_public_no_uq').on(t.publicNo),
      unique('vacancy_id_vertical_uq').on(t.id, t.verticalId),
      check('vacancy_bonus_amount_chk', bonusAmountRule(t.bonusAmountMinor)),
      check(
        'vacancy_bonus_override_chk',
        sql`${t.bonusAmountMinor} is null or ${t.bonusOverride}`,
      ),
      foreignKey({
        columns: [t.positionId, t.verticalId],
        foreignColumns: [position.id, position.verticalId],
        name: 'vacancy_position_vertical_fk',
      }).onDelete('restrict'),
      foreignKey({
        columns: [t.clonedFromVacancyId],
        foreignColumns: [t.id],
        name: 'vacancy_cloned_from_fk',
      }).onDelete('set null'),
      check(
        'vacancy_cloned_from_chk',
        sql`${t.clonedFromVacancyId} IS NULL OR ${t.clonedFromVacancyId} <> ${t.id}`,
      ),
      check('vacancy_public_no_chk', sql`${t.publicNo} > 0`),
      check('vacancy_title_chk', sql`length(trim(${t.title})) > 0`),
      check(
        'vacancy_status_chk',
        sql`${t.status} IN ('DRAFT','OPEN','ON_HOLD','FILLED','CANCELLED')`,
      ),
      check(
        'vacancy_position_chk',
        sql`${t.status} IN ('DRAFT','CANCELLED') OR ${t.positionId} IS NOT NULL`,
      ),
      check(
        'vacancy_team_lead_chk',
        sql`${t.recruiterInitiated} OR ${t.teamLeadId} IS NOT NULL OR ${t.status} <> 'DRAFT'`,
      ),
      check('vacancy_headcount_chk', sql`${t.headcount} >= 1`),
      check(
        'vacancy_work_format_chk',
        sql`${t.workFormat} IS NULL OR ${t.workFormat} IN ('REMOTE','OFFICE','HYBRID')`,
      ),
      check(
        'vacancy_priority_chk',
        sql`${t.priorityFlag} IN ('NORMAL','URGENT')`,
      ),
      check(
        'vacancy_probation_days_chk',
        sql`${t.probationDays} BETWEEN 30 AND 90`,
      ),
      check('vacancy_source_chk', sql`${t.source} IN ('APP','TELEGRAM_BOT')`),
      check(
        'vacancy_salary_chk',
        sql`(${t.salaryMinMinor} IS NULL OR ${t.salaryMinMinor} >= 0) AND (${t.salaryMaxMinor} IS NULL OR ${t.salaryMaxMinor} >= 0) AND (${t.salaryMinMinor} IS NULL OR ${t.salaryMaxMinor} IS NULL OR ${t.salaryMinMinor} <= ${t.salaryMaxMinor}) AND ((${t.salaryMinMinor} IS NULL AND ${t.salaryMaxMinor} IS NULL) = (${t.salaryCurrency} IS NULL)) AND (${t.salaryCurrency} IS NULL OR ${t.salaryCurrency} ~ '^[A-Z]{3}$')`,
      ),
      check(
        'vacancy_closed_chk',
        sql`(${t.closedAt} IS NOT NULL) = (${t.status} IN ('FILLED','CANCELLED'))`,
      ),
      check(
        'vacancy_opened_chk',
        sql`${t.status} IN ('DRAFT','CANCELLED') OR ${t.openedAt} IS NOT NULL`,
      ),
      check(
        'vacancy_cancelled_chk',
        sql`(${t.cancelledAt} IS NOT NULL) = (${t.status} = 'CANCELLED') AND (${t.cancelledAt} IS NULL OR ${t.cancelledAt} = ${t.closedAt})`,
      ),
      check(
        'vacancy_soft_delete_chk',
        sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL) AND (${t.deletedAt} IS NULL OR length(trim(coalesce(${t.deleteReason}, ''))) > 0)`,
      ),
      check('vacancy_version_chk', sql`${t.version} > 0`),
      check(
        'vacancy_tl_priority_override_chk',
        sql`${t.tlPriorityOverride} BETWEEN 0 AND 99`,
      ),
      check(
        'vacancy_tl_priority_override_lead_chk',
        sql`${t.tlPriorityOverride} IS NULL OR ${t.teamLeadId} IS NOT NULL`,
      ),
      index('vacancy_vertical_list_idx')
        .on(t.verticalId, t.publicNo.desc())
        .where(sql`${t.deletedAt} IS NULL`),
      index('vacancy_status_list_idx')
        .on(t.status, t.publicNo.desc())
        .where(sql`${t.deletedAt} IS NULL`),
      index('vacancy_priority_list_idx')
        .on(t.priorityFlag, t.publicNo.desc())
        .where(sql`${t.deletedAt} IS NULL`),
      index('vacancy_team_lead_list_idx')
        .on(t.teamLeadId, t.publicNo.desc())
        .where(sql`${t.deletedAt} IS NULL`),
      index('vacancy_position_idx')
        .on(t.positionId, t.verticalId)
        .where(sql`${t.deletedAt} IS NULL`),
      index('vacancy_position_open_idx')
        .on(t.positionId, t.verticalId)
        .where(sql`${t.deletedAt} IS NULL AND ${t.status} = 'OPEN'`),
      index('vacancy_cloned_from_idx')
        .on(t.clonedFromVacancyId)
        .where(sql`${t.clonedFromVacancyId} IS NOT NULL`),
      index('vacancy_draft_author_idx')
        .on(t.createdBy, t.publicNo.desc())
        .where(sql`${t.deletedAt} IS NULL AND ${t.status} = 'DRAFT'`),
      index('vacancy_title_trgm_idx')
        .using('gin', sql`${t.title} gin_trgm_ops`)
        .where(sql`${t.deletedAt} IS NULL`),
    ],
  )
  .enableRLS();

export const vacancyRecruiter = app
  .table(
    'vacancy_recruiter',
    {
      vacancyId: uuid('vacancy_id')
        .notNull()
        .references(() => vacancy.id, { onDelete: 'restrict' }),
      userId: uuid('user_id')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
      assignedAt: instant('assigned_at').notNull().defaultNow(),
      assignedBy: uuid('assigned_by')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
    },
    (t) => [
      primaryKey({ columns: [t.vacancyId, t.userId] }),
      index('vacancy_recruiter_user_idx').on(t.userId, t.vacancyId),
    ],
  )
  .enableRLS();

export const idempotencyKey = app
  .table(
    'idempotency_key',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      userId: uuid('user_id')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
      operation: text('operation').notNull(),
      key: text('key').notNull(),
      requestHash: text('request_hash').notNull(),
      resourceId: uuid('resource_id').notNull(),
      createdAt: instant('created_at').notNull().defaultNow(),
    },
    (t) => [
      uniqueIndex('idempotency_key_uq').on(t.userId, t.operation, t.key),
      index('idempotency_key_created_idx').on(t.createdAt),
      check('idempotency_key_chk', sql`${t.key} ~ '^[A-Za-z0-9_-]{16,64}$'`),
    ],
  )
  .enableRLS();

export const activeStages = ACTIVE_APPLICATION_STAGES;
export const applicationStages = APPLICATION_STAGES;
export const sourceChannels = CANDIDATE_SOURCE_CHANNELS;

const activeStageList = ACTIVE_APPLICATION_STAGES.map((s) => `'${s}'`).join(
  ',',
);
const userRef = (name: string) =>
  uuid(name).references(() => appUser.id, { onDelete: 'restrict' });

export const rejectionReason = app
  .table(
    'rejection_reason',
    {
      code: text('code').primaryKey(),
      labelUk: text('label_uk').notNull(),
      requiresComment: boolean('requires_comment').notNull().default(false),
      isSystem: boolean('is_system').notNull().default(false),
      isActive: boolean('is_active').notNull().default(true),
      offeredInForm: boolean('offered_in_form').notNull().default(true),
      offeredToTeamLead: boolean('offered_to_team_lead')
        .notNull()
        .default(false),
      offeredInProbation: boolean('offered_in_probation')
        .notNull()
        .default(false),
      sortOrder: smallint('sort_order').notNull().default(0),
      ...timestamps(),
    },
    (t) => [
      check('rejection_reason_code_chk', sql`${t.code} ~ '^[A-Z][A-Z0-9_]*$'`),
      check(
        'rejection_reason_system_chk',
        sql`NOT ${t.isSystem} OR ${t.isActive}`,
      ),
    ],
  )
  .enableRLS();

export const candidate = app
  .table(
    'candidate',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      publicNo: bigint('public_no', { mode: 'bigint' })
        .notNull()
        .generatedAlwaysAsIdentity(),
      verticalId: uuid('vertical_id')
        .notNull()
        .references(() => vertical.id, { onDelete: 'restrict' }),
      fullName: text('full_name'),
      email: text('email'),
      emailNormalized: text('email_normalized'),
      phone: text('phone'),
      phoneE164: text('phone_e164'),
      telegram: text('telegram'),
      telegramNormalized: text('telegram_normalized'),
      linkedinUrl: text('linkedin_url'),
      linkedinNormalized: text('linkedin_normalized'),
      portfolioUrls: text('portfolio_urls')
        .array()
        .notNull()
        .default(sql`'{}'`),
      location: text('location'),
      currentCompany: text('current_company'),
      currentTitle: text('current_title'),
      expectedSalaryMinor: bigint('expected_salary_minor', { mode: 'bigint' }),
      expectedSalaryCurrency: char('expected_salary_currency', { length: 3 }),
      summaryDoc: jsonb('summary_doc'),
      tags: text('tags')
        .array()
        .notNull()
        .default(sql`'{}'`),
      sourceChannel: text('source_channel', { enum: sourceChannels }),
      consentGivenOn: date('consent_given_on'),
      formerEmployee: boolean('former_employee').notNull().default(false),
      formerEmployeeLeftOn: date('former_employee_left_on'),
      sourcerId: userRef('sourcer_id').notNull(),
      ownerId: userRef('owner_id').notNull(),
      sourcerSince: instant('sourcer_since').notNull(),
      lastActivityAt: instant('last_activity_at').notNull(),
      mergedIntoId: uuid('merged_into_id').references(
        (): AnyPgColumn => candidate.id,
        { onDelete: 'restrict' },
      ),
      photoFileId: uuid('photo_file_id')
        .unique('candidate_photo_file_uq')
        .references(() => fileObject.id, { onDelete: 'restrict' }),
      searchName: text('search_name').notNull().default(''),
      searchContacts: text('search_contacts').notNull().default(''),
      version: version(),
      purgedAt: instant('purged_at'),
      purgedBy: userRef('purged_by'),
      createdBy: userRef('created_by'),
      deletedAt: instant('deleted_at'),
      deletedBy: userRef('deleted_by'),
      deleteReason: text('delete_reason'),
      ...timestamps(),
    },
    (t) => [
      unique('candidate_public_no_uq').on(t.publicNo),
      check('candidate_version_chk', sql`${t.version} > 0`),
      check(
        'candidate_name_chk',
        sql`${t.purgedAt} IS NOT NULL OR ${t.fullName} IS NOT NULL`,
      ),
      check(
        'candidate_purged_pii_null_chk',
        sql`${t.purgedAt} IS NULL OR num_nonnulls(${t.fullName}, ${t.email}, ${t.emailNormalized}, ${t.phone}, ${t.phoneE164}, ${t.telegram}, ${t.telegramNormalized}, ${t.linkedinUrl}, ${t.linkedinNormalized}, ${t.location}, ${t.currentCompany}, ${t.currentTitle}, ${t.expectedSalaryMinor}, ${t.summaryDoc}, ${t.formerEmployeeLeftOn}, ${t.photoFileId}) = 0`,
      ),
      check(
        'candidate_search_chk',
        sql`${t.purgedAt} IS NULL OR (${t.searchName} = '' AND ${t.searchContacts} = '')`,
      ),
      check('candidate_tags_chk', sql`cardinality(${t.tags}) <= 20`),
      check(
        'candidate_keys_chk',
        sql`(${t.email} IS NOT NULL OR ${t.emailNormalized} IS NULL) AND (${t.phone} IS NOT NULL OR ${t.phoneE164} IS NULL) AND (${t.telegram} IS NOT NULL OR ${t.telegramNormalized} IS NULL) AND (${t.linkedinUrl} IS NOT NULL OR ${t.linkedinNormalized} IS NULL)`,
      ),
      check('candidate_linkedin_chk', sql`${t.linkedinUrl} ~ '^https://'`),
      check(
        'candidate_salary_chk',
        sql`(${t.expectedSalaryMinor} IS NULL) = (${t.expectedSalaryCurrency} IS NULL) AND (${t.expectedSalaryMinor} IS NULL OR ${t.expectedSalaryMinor} >= 0) AND (${t.expectedSalaryCurrency} IS NULL OR ${t.expectedSalaryCurrency} ~ '^[A-Z]{3}$')`,
      ),
      check(
        'candidate_source_channel_chk',
        sql`${t.sourceChannel} IN ('LINKEDIN','DJINNI','TELEGRAM','REFERRAL','OTHER')`,
      ),
      check(
        'candidate_former_employee_chk',
        sql`${t.formerEmployee} OR ${t.formerEmployeeLeftOn} IS NULL`,
      ),
      check('candidate_merged_chk', sql`${t.mergedIntoId} <> ${t.id}`),
      check(
        'candidate_soft_delete_chk',
        sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL) AND (${t.deletedAt} IS NULL OR ${t.deleteReason} IS NOT NULL OR ${t.purgedAt} IS NOT NULL)`,
      ),
      index('candidate_vertical_activity_idx')
        .on(
          t.verticalId,
          t.lastActivityAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_sourcer_activity_idx')
        .on(
          t.sourcerId,
          t.lastActivityAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_owner_activity_idx')
        .on(
          t.ownerId,
          t.lastActivityAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_search_name_idx')
        .using('gin', sql`${t.searchName} gin_trgm_ops`)
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_search_contacts_idx')
        .using('gin', sql`${t.searchContacts} gin_trgm_ops`)
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_deleted_idx')
        .on(
          t.verticalId,
          t.deletedAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NOT NULL`),
      uniqueIndex('candidate_email_uq')
        .on(t.emailNormalized)
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.purgedAt} IS NULL AND ${t.emailNormalized} IS NOT NULL`,
        ),
      uniqueIndex('candidate_phone_uq')
        .on(t.phoneE164)
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.purgedAt} IS NULL AND ${t.phoneE164} IS NOT NULL`,
        ),
      uniqueIndex('candidate_telegram_uq')
        .on(t.telegramNormalized)
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.purgedAt} IS NULL AND ${t.telegramNormalized} IS NOT NULL`,
        ),
      uniqueIndex('candidate_linkedin_uq')
        .on(t.linkedinNormalized)
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.purgedAt} IS NULL AND ${t.linkedinNormalized} IS NOT NULL`,
        ),
      index('candidate_tags_idx')
        .using('gin', t.tags)
        .where(sql`${t.deletedAt} IS NULL`),
      index('candidate_merged_into_idx')
        .on(t.mergedIntoId)
        .where(sql`${t.mergedIntoId} IS NOT NULL`),
    ],
  )
  .enableRLS();

export const candidatePiiColumns = [
  'fullName',
  'email',
  'emailNormalized',
  'phone',
  'phoneE164',
  'telegram',
  'telegramNormalized',
  'linkedinUrl',
  'linkedinNormalized',
  'portfolioUrls',
  'location',
  'currentCompany',
  'currentTitle',
  'expectedSalaryMinor',
  'expectedSalaryCurrency',
  'summaryDoc',
  'tags',
  'formerEmployeeLeftOn',
  'photoFileId',
  'searchName',
  'searchContacts',
  'deleteReason',
] as const satisfies readonly (keyof typeof candidate.$inferSelect)[];

export const candidateVerticalTransfer = app
  .table(
    'candidate_vertical_transfer',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      candidateId: uuid('candidate_id')
        .notNull()
        .references(() => candidate.id, { onDelete: 'restrict' }),
      fromVerticalId: uuid('from_vertical_id')
        .notNull()
        .references(() => vertical.id, { onDelete: 'restrict' }),
      toVerticalId: uuid('to_vertical_id')
        .notNull()
        .references(() => vertical.id, { onDelete: 'restrict' }),
      transferredBy: userRef('transferred_by').notNull(),
      transferredAt: instant('transferred_at').notNull(),
      eventId: bigint('event_id', { mode: 'bigint' })
        .notNull()
        .unique('candidate_vertical_transfer_event_uq')
        .references(() => entityEvent.id, { onDelete: 'restrict' }),
    },
    (t) => [
      check(
        'candidate_vertical_transfer_chk',
        sql`${t.fromVerticalId} <> ${t.toVerticalId}`,
      ),
      index('candidate_vertical_transfer_candidate_idx').on(
        t.candidateId,
        t.transferredAt.desc().nullsFirst(),
      ),
    ],
  )
  .enableRLS();

export const candidateFile = app
  .table(
    'candidate_file',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      candidateId: uuid('candidate_id')
        .notNull()
        .references(() => candidate.id, { onDelete: 'restrict' }),
      fileObjectId: uuid('file_object_id')
        .notNull()
        .unique('candidate_file_object_uq')
        .references(() => fileObject.id, { onDelete: 'restrict' }),
      kind: text('kind', { enum: ['CV', 'ATTACHMENT'] }).notNull(),
      version: smallint('version').notNull(),
      createdAt: instant('created_at').notNull().defaultNow(),
      createdBy: userRef('created_by').notNull(),
      deletedAt: instant('deleted_at'),
      deletedBy: userRef('deleted_by'),
      deleteReason: text('delete_reason'),
    },
    (t) => [
      unique('candidate_file_version_uq').on(t.candidateId, t.kind, t.version),
      check('candidate_file_version_chk', sql`${t.version} > 0`),
      check(
        'candidate_file_soft_delete_chk',
        sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL) AND (${t.deletedAt} IS NULL OR length(trim(coalesce(${t.deleteReason}, ''))) > 0) AND (${t.kind} <> 'CV' OR ${t.deletedAt} IS NULL)`,
      ),
      index('candidate_file_candidate_idx')
        .on(t.candidateId, t.createdAt.desc().nullsFirst())
        .where(sql`${t.deletedAt} IS NULL`),
    ],
  )
  .enableRLS();

export const application = app
  .table(
    'application',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      candidateId: uuid('candidate_id')
        .notNull()
        .references(() => candidate.id, { onDelete: 'restrict' }),
      vacancyId: uuid('vacancy_id').notNull(),
      verticalId: uuid('vertical_id').notNull(),
      positionId: uuid('position_id'),
      teamLeadId: userRef('team_lead_id'),
      stage: text('stage', { enum: applicationStages })
        .notNull()
        .default('NEW'),
      maxStageReached: smallint('max_stage_reached').notNull().default(1),
      version: version(),
      ownerId: userRef('owner_id').notNull(),
      sourcerId: userRef('sourcer_id').notNull(),
      sourceType: text('source_type', {
        enum: ['DIRECT', 'POSITION', 'ROUTED'],
      }).notNull(),
      tlDecision: text('tl_decision', { enum: ['PENDING', 'ACCEPTED'] }),
      tlDecidedAt: instant('tl_decided_at'),
      tlDecidedBy: userRef('tl_decided_by'),
      tlDecidedFor: userRef('tl_decided_for'),
      tlRejectedAt: instant('tl_rejected_at'),
      tlRemindOn: date('tl_remind_on'),
      tlEscalateOn: date('tl_escalate_on'),
      closedFromStage: text('closed_from_stage', { enum: activeStages }),
      handoverDueAt: instant('handover_due_at'),
      handoverAt: instant('handover_at'),
      routed: boolean('routed').notNull().default(false),
      routedFromApplicationId: uuid('routed_from_application_id').references(
        (): AnyPgColumn => application.id,
        { onDelete: 'restrict' },
      ),
      handoverOffer: text('handover_offer', {
        enum: ['SUGGEST', 'PICK', 'PICK_HEAD'],
      }),
      reactivatedFromApplicationId: uuid(
        'reactivated_from_application_id',
      ).references((): AnyPgColumn => application.id, { onDelete: 'restrict' }),
      closedReasonCode: text('closed_reason_code').references(
        () => rejectionReason.code,
        { onDelete: 'restrict' },
      ),
      closedAt: instant('closed_at'),
      closedBy: userRef('closed_by'),
      submittedAt: instant('submitted_at'),
      stageEnteredAt: instant('stage_entered_at').notNull(),
      lastActivityAt: instant('last_activity_at').notNull(),
      createdBy: userRef('created_by'),
      deletedAt: instant('deleted_at'),
      deletedBy: userRef('deleted_by'),
      deleteReason: text('delete_reason'),
      bonusAmountMinor: bigint('bonus_amount_minor', { mode: 'bigint' }),
      bonusScheme: text('bonus_scheme', { enum: BONUS_SCHEMES }),
      bonusFixedAt: instant('bonus_fixed_at'),
      ...timestamps(),
    },
    (t) => [
      unique('application_id_vertical_uq').on(t.id, t.verticalId),
      foreignKey({
        columns: [t.vacancyId, t.verticalId],
        foreignColumns: [vacancy.id, vacancy.verticalId],
        name: 'application_vacancy_vertical_fk',
      }).onDelete('restrict'),
      foreignKey({
        columns: [t.positionId, t.verticalId],
        foreignColumns: [position.id, position.verticalId],
        name: 'application_position_vertical_fk',
      }).onDelete('restrict'),
      check('application_version_chk', sql`${t.version} > 0`),
      check(
        'application_bonus_amount_chk',
        bonusAmountRule(t.bonusAmountMinor),
      ),
      check(
        'application_bonus_scheme_chk',
        sql`${t.bonusScheme} IN (${sqlList(BONUS_SCHEMES)})`,
      ),
      check(
        'application_bonus_terms_chk',
        sql`(${t.bonusAmountMinor} is null) = (${t.bonusScheme} is null) and (${t.bonusAmountMinor} is null or ${t.bonusFixedAt} is not null)`,
      ),
      check(
        'application_stage_chk',
        sql`${t.stage} IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION','PROBATION_PASSED','REJECTED','WITHDRAWN','PROBATION_FAILED')`,
      ),
      check(
        'application_max_stage_chk',
        sql`${t.maxStageReached} BETWEEN 1 AND 8 AND ${t.maxStageReached} >= app.stage_rank(${t.stage})`,
      ),
      check(
        'application_closed_chk',
        sql`(${t.closedAt} IS NULL) = (${t.stage} IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION'))`,
      ),
      check(
        'application_reason_chk',
        sql`${t.stage} <> 'REJECTED' OR ${t.closedReasonCode} IS NOT NULL`,
      ),
      check(
        'application_routed_chk',
        sql`NOT ${t.routed} OR ${t.stage} = 'REJECTED'`,
      ),
      check(
        'application_source_chk',
        sql`${t.sourceType} IN ('DIRECT','POSITION','ROUTED') AND (${t.sourceType} = 'ROUTED') = (${t.routedFromApplicationId} IS NOT NULL)`,
      ),
      check(
        'application_tl_decision_chk',
        sql`${t.tlDecision} IS NULL OR (${t.tlDecision} IN ('PENDING','ACCEPTED') AND ${t.maxStageReached} >= 3)`,
      ),
      check(
        'application_soft_delete_chk',
        sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL) AND (${t.deletedAt} IS NULL OR ${t.deleteReason} IS NOT NULL)`,
      ),
      check(
        'application_closed_from_chk',
        sql`${t.closedFromStage} IS NULL OR (${t.closedFromStage} IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION') AND ${t.stage} IN ('REJECTED','WITHDRAWN','PROBATION_FAILED'))`,
      ),
      check(
        'application_handover_chk',
        sql`${t.handoverAt} IS NULL OR ${t.handoverDueAt} IS NOT NULL`,
      ),
      check(
        'application_routed_handover_chk',
        sql`NOT ${t.routed} OR ${t.handoverAt} IS NOT NULL`,
      ),
      check(
        'application_handover_offer_chk',
        sql`${t.handoverOffer} IS NULL OR (${t.handoverOffer} IN ('SUGGEST','PICK','PICK_HEAD') AND ${t.stage} = 'REJECTED' AND ${t.handoverAt} IS NOT NULL AND NOT ${t.routed})`,
      ),
      check(
        'application_tl_remind_chk',
        sql`(${t.tlRemindOn} IS NULL) = (${t.tlEscalateOn} IS NULL) AND (${t.tlRemindOn} IS NULL OR ${t.tlEscalateOn} > ${t.tlRemindOn})`,
      ),
      index('application_board_vertical_idx')
        .on(
          t.verticalId,
          t.stage,
          t.stageEnteredAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.stage} IN (${sql.raw(activeStageList)})`,
        ),
      index('application_board_owner_idx')
        .on(
          t.ownerId,
          t.stage,
          t.stageEnteredAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.stage} IN (${sql.raw(activeStageList)})`,
        ),
      index('application_board_sourcer_idx')
        .on(
          t.sourcerId,
          t.stage,
          t.stageEnteredAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.stage} IN (${sql.raw(activeStageList)})`,
        ),
      index('application_board_team_lead_idx')
        .on(
          t.teamLeadId,
          t.stage,
          t.stageEnteredAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.stage} IN (${sql.raw(activeStageList)}) AND ${t.maxStageReached} >= 3`,
        ),
      index('statistics_application_added_idx')
        .on(t.createdAt.desc(), t.id.desc())
        .where(sql`${t.deletedAt} is null and ${t.sourceType} <> 'ROUTED'`),
      index('statistics_application_decision_idx')
        .on(t.tlDecidedAt, t.teamLeadId)
        .where(sql`${t.deletedAt} is null and ${t.tlDecidedAt} is not null`),
      index('statistics_application_rejected_idx')
        .on(t.closedAt)
        .where(
          sql`${t.deletedAt} is null and ${t.stage} = 'REJECTED' and not ${t.routed}`,
        ),
      index('application_bonus_hiring_idx')
        .on(t.id)
        .where(
          sql`${t.bonusAmountMinor} is not null AND ${t.stage} IN ('OFFER','PROBATION','PROBATION_PASSED')`,
        ),
      index('application_tl_recorded_idx')
        .on(t.teamLeadId, t.tlDecidedAt.desc().nullsFirst())
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.tlDecidedBy} <> ${t.teamLeadId}`,
        ),
      uniqueIndex('application_routed_from_uq')
        .on(t.routedFromApplicationId)
        .where(sql`${t.routedFromApplicationId} IS NOT NULL`),
      index('application_tl_rejection_idx')
        .on(t.candidateId, t.positionId)
        .where(sql`${t.tlRejectedAt} IS NOT NULL`),
      index('application_handover_offer_idx')
        .on(t.ownerId, t.closedAt)
        .where(sql`${t.handoverOffer} IS NOT NULL AND ${t.deletedAt} IS NULL`),
      index('application_handover_due_idx')
        .on(t.handoverDueAt)
        .where(sql`${t.handoverAt} IS NULL AND ${t.handoverDueAt} IS NOT NULL`),
      index('application_vacancy_activity_idx')
        .on(
          t.vacancyId,
          t.lastActivityAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('application_vacancy_stage_idx')
        .on(
          t.vacancyId,
          t.stage,
          t.stageEnteredAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('application_candidate_idx')
        .on(t.candidateId, t.createdAt.desc().nullsFirst())
        .where(sql`${t.deletedAt} IS NULL`),
      index('application_owner_idx')
        .on(t.ownerId, t.candidateId)
        .where(sql`${t.deletedAt} IS NULL`),
      index('application_team_lead_idx')
        .on(t.teamLeadId, t.candidateId)
        .where(sql`${t.deletedAt} IS NULL AND ${t.maxStageReached} >= 3`),
      index('application_vertical_stage_idx')
        .on(t.verticalId, t.maxStageReached, t.candidateId)
        .where(sql`${t.deletedAt} IS NULL`),
      uniqueIndex('application_active_in_group_uq')
        .on(t.candidateId, t.positionId)
        .where(
          sql`${t.deletedAt} IS NULL AND ${t.stage} IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION')`,
        ),
      index('application_sourcer_idx')
        .on(
          t.sourcerId,
          t.createdAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
          t.candidateId,
        )
        .where(sql`${t.deletedAt} IS NULL`),
    ],
  )
  .enableRLS();

export const interview = app
  .table(
    'interview',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      kind: text('kind', { enum: INTERVIEW_KINDS }).notNull(),
      status: text('status', { enum: INTERVIEW_STATUSES })
        .notNull()
        .default('SCHEDULED'),
      meetUrl: text('meet_url'),
      scheduledAt: instant('scheduled_at').notNull(),
      durationMinutes: smallint('duration_minutes')
        .notNull()
        .default(INTERVIEW_DURATION_DEFAULT),
      interviewerId: userRef('interviewer_id'),
      result: text('result', { enum: INTERVIEW_RESULTS }),
      resultRecordedBy: userRef('result_recorded_by'),
      resultRecordedFor: userRef('result_recorded_for'),
      completedAt: instant('completed_at'),
      cancelledAt: instant('cancelled_at'),
      createdBy: userRef('created_by'),
      scheduleRevision: integer('schedule_revision').notNull().default(1),
      ...timestamps(),
    },
    (t) => [
      check(
        'interview_kind_chk',
        sql`${t.kind} IN ('SCREENING','TL_INTERVIEW')`,
      ),
      check(
        'interview_status_chk',
        sql`${t.status} IN ('SCHEDULED','RESCHEDULE_PENDING','COMPLETED','NO_SHOW_CANDIDATE','NO_SHOW_TL','CANCELLED')`,
      ),
      check(
        'interview_duration_chk',
        sql`${t.durationMinutes} BETWEEN ${sql.raw(String(INTERVIEW_DURATION_MIN))} AND ${sql.raw(String(INTERVIEW_DURATION_MAX))}`,
      ),
      check(
        'interview_meet_url_chk',
        sql`${t.meetUrl} IS NULL OR ${t.meetUrl} ~ ${sql.raw(`'${MEET_URL_PATTERN}'`)}`,
      ),
      check(
        'interview_meet_url_required_chk',
        sql`(${t.kind} = 'SCREENING' OR ${t.meetUrl} IS NOT NULL) AND (${t.status} <> 'COMPLETED' OR ${t.meetUrl} IS NOT NULL)`,
      ),
      check(
        'interview_interviewer_chk',
        sql`${t.kind} <> 'TL_INTERVIEW' OR ${t.interviewerId} IS NOT NULL`,
      ),
      check(
        'interview_result_chk',
        sql`(${t.result} IS NULL OR (${t.result} IN ('PASS','REJECT') AND ${t.kind} = 'TL_INTERVIEW' AND ${t.status} = 'COMPLETED')) AND (${t.resultRecordedBy} IS NULL OR ${t.result} IS NOT NULL)`,
      ),
      check(
        'interview_result_for_chk',
        sql`${t.resultRecordedFor} IS NULL OR ${t.result} IS NOT NULL`,
      ),
      check(
        'interview_completed_chk',
        sql`(${t.status} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`,
      ),
      check(
        'interview_cancelled_chk',
        sql`(${t.status} = 'CANCELLED') = (${t.cancelledAt} IS NOT NULL)`,
      ),
      unique('interview_id_application_uq').on(t.id, t.applicationId),
      check('interview_revision_chk', sql`${t.scheduleRevision} > 0`),
      check(
        'interview_tl_result_chk',
        sql`${t.kind} <> 'TL_INTERVIEW' OR ${t.status} <> 'COMPLETED' OR ${t.result} IS NOT NULL`,
      ),
      uniqueIndex('interview_open_uq')
        .on(t.applicationId)
        .where(sql`${t.status} IN ('SCHEDULED','RESCHEDULE_PENDING')`),
      index('interview_result_recorded_for_idx')
        .on(t.resultRecordedFor, t.completedAt)
        .where(sql`${t.resultRecordedBy} <> ${t.resultRecordedFor}`),
      index('interview_application_idx').on(
        t.applicationId,
        t.scheduledAt.desc().nullsFirst(),
      ),
      index('interview_calendar_idx')
        .on(t.scheduledAt, t.id)
        .where(sql`${t.status} <> 'CANCELLED'`),
    ],
  )
  .enableRLS();

type RescheduleSlot = { readonly startsAt: string };

const slotCount = (column: AnyPgColumn) =>
  sql`CASE WHEN jsonb_typeof(${column}) = 'array' THEN jsonb_array_length(${column}) BETWEEN ${sql.raw(String(RESCHEDULE_SLOTS_MIN))} AND ${sql.raw(String(RESCHEDULE_SLOTS_MAX))} ELSE false END`;

export const rescheduleRequest = app
  .table(
    'reschedule_request',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      interviewId: uuid('interview_id').notNull(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      requestedBy: userRef('requested_by').notNull(),
      status: text('status', { enum: RESCHEDULE_STATUSES })
        .notNull()
        .default('PENDING_RECRUITER'),
      slots: jsonb('slots').$type<readonly RescheduleSlot[]>().notNull(),
      counterSlots: jsonb('counter_slots').$type<readonly RescheduleSlot[]>(),
      confirmedSlotAt: instant('confirmed_slot_at'),
      answeredBy: userRef('answered_by'),
      answeredAt: instant('answered_at'),
      closedReason: text('closed_reason', { enum: RESCHEDULE_CLOSED_REASONS }),
      ...timestamps(),
    },
    (t) => [
      foreignKey({
        columns: [t.interviewId, t.applicationId],
        foreignColumns: [interview.id, interview.applicationId],
        name: 'reschedule_request_interview_application_fk',
      }).onDelete('restrict'),
      check(
        'reschedule_status_chk',
        sql`${t.status} IN ('PENDING_RECRUITER','PENDING_TL','CONFIRMED','CANCELLED')`,
      ),
      check('reschedule_slots_chk', slotCount(t.slots)),
      check(
        'reschedule_counter_chk',
        sql`${t.counterSlots} IS NULL OR ${slotCount(t.counterSlots)}`,
      ),
      check(
        'reschedule_pending_tl_chk',
        sql`${t.status} <> 'PENDING_TL' OR ${t.counterSlots} IS NOT NULL`,
      ),
      check(
        'reschedule_confirmed_chk',
        sql`(${t.status} = 'CONFIRMED') = (${t.confirmedSlotAt} IS NOT NULL)`,
      ),
      check(
        'reschedule_closed_chk',
        sql`(${t.status} = 'CANCELLED') = (${t.closedReason} IS NOT NULL) AND (${t.closedReason} IS NULL OR ${t.closedReason} IN ('SUPERSEDED','TIME_CHANGED','NO_SHOW','CLOSED'))`,
      ),
      uniqueIndex('reschedule_pending_uq')
        .on(t.interviewId)
        .where(sql`${t.status} IN ('PENDING_RECRUITER','PENDING_TL')`),
      index('reschedule_pending_idx')
        .on(t.applicationId)
        .where(sql`${t.status} IN ('PENDING_RECRUITER','PENDING_TL')`),
      index('statistics_reschedule_created_idx').on(t.createdAt),
      index('reschedule_application_idx').on(t.applicationId, t.createdAt),
    ],
  )
  .enableRLS();

export const notificationDelivery = app
  .table(
    'notification_delivery',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      type: text('type').notNull(),
      channel: text('channel').notNull().default('EMAIL'),
      recipientKind: text('recipient_kind', {
        enum: DELIVERY_RECIPIENT_KINDS,
      }).notNull(),
      recipientUserId: userRef('recipient_user_id'),
      recipientCandidateId: uuid('recipient_candidate_id').references(
        () => candidate.id,
        { onDelete: 'restrict' },
      ),
      entityType: text('entity_type').notNull(),
      entityId: uuid('entity_id').notNull(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      revision: integer('revision').notNull(),
      params: jsonb('params').$type<DeliveryParams>().notNull().default({}),
      status: text('status', { enum: DELIVERY_STATUSES })
        .notNull()
        .default('PENDING'),
      reasonCode: text('reason_code'),
      attempts: smallint('attempts').notNull().default(0),
      nextAttemptAt: instant('next_attempt_at'),
      providerMessageId: text('provider_message_id'),
      lastErrorCode: text('last_error_code'),
      dedupeKey: text('dedupe_key').notNull(),
      manualSentOn: date('manual_sent_on'),
      manualBy: userRef('manual_by'),
      sentAt: instant('sent_at'),
      ...timestamps(),
    },
    (t) => [
      check(
        'delivery_status_chk',
        sql`${t.status} IN ('PENDING','RETRY','SENT','DELIVERED','BOUNCED','FAILED','CANCELLED','SKIPPED','MANUAL_REQUIRED','SENT_MANUALLY')`,
      ),
      check(
        'delivery_recipient_chk',
        sql`(${t.recipientKind} = 'USER' AND ${t.recipientUserId} IS NOT NULL AND ${t.recipientCandidateId} IS NULL) OR (${t.recipientKind} = 'CANDIDATE' AND ${t.recipientCandidateId} IS NOT NULL AND ${t.recipientUserId} IS NULL)`,
      ),
      check(
        'delivery_due_chk',
        sql`(${t.status} IN ('PENDING','RETRY')) = (${t.nextAttemptAt} IS NOT NULL)`,
      ),
      check(
        'delivery_manual_chk',
        sql`(${t.status} = 'SENT_MANUALLY') = (${t.manualSentOn} IS NOT NULL) AND (${t.status} = 'SENT_MANUALLY') = (${t.manualBy} IS NOT NULL)`,
      ),
      check(
        'delivery_attempts_chk',
        sql`${t.attempts} BETWEEN 0 AND ${sql.raw(String(DELIVERY_ATTEMPTS_MAX))}`,
      ),
      uniqueIndex('notification_delivery_dedupe_uq').on(t.dedupeKey),
      uniqueIndex('notification_delivery_provider_uq')
        .on(t.providerMessageId)
        .where(sql`${t.providerMessageId} IS NOT NULL`),
      index('notification_delivery_due_idx')
        .on(t.nextAttemptAt)
        .where(sql`${t.status} IN ('PENDING','RETRY')`),
      index('notification_delivery_application_idx').on(
        t.applicationId,
        t.createdAt.desc().nullsFirst(),
      ),
      index('notification_delivery_candidate_due_idx')
        .on(t.recipientCandidateId)
        .where(sql`${t.status} IN ('PENDING','RETRY')`),
    ],
  )
  .enableRLS();

export const vacancyStageCount = app
  .table(
    'vacancy_stage_count',
    {
      vacancyId: uuid('vacancy_id')
        .notNull()
        .references(() => vacancy.id, { onDelete: 'restrict' }),
      stage: text('stage', { enum: applicationStages }).notNull(),
      count: integer('count').notNull().default(0),
    },
    (t) => [
      primaryKey({ columns: [t.vacancyId, t.stage] }),
      check(
        'vacancy_stage_count_stage_chk',
        sql`${t.stage} IN ('NEW','IN_WORK','SUBMITTED_TO_TL','TL_INTERVIEW','POLYGRAPH','OFFER','PROBATION','PROBATION_PASSED','REJECTED','WITHDRAWN','PROBATION_FAILED')`,
      ),
      check('vacancy_stage_count_count_chk', sql`${t.count} >= 0`),
    ],
  )
  .enableRLS();

export const authSessionStatus = app
  .view('auth_session_status', {
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
    notAfter: instant('not_after'),
    createdAt: instant('created_at'),
  })
  .existing();

export const authMfaTotp = app
  .view('auth_mfa_totp', {
    id: uuid('id').notNull(),
    userId: uuid('user_id').notNull(),
  })
  .existing();

export const comment = app
  .table(
    'comment',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      authorId: userRef('author_id').notNull(),
      createdAt: instant('created_at').notNull(),
      version: version(),
      deletedAt: instant('deleted_at'),
      deletedBy: userRef('deleted_by'),
    },
    (t) => [
      check('comment_version_chk', sql`${t.version} > 0`),
      check(
        'comment_soft_delete_chk',
        sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL)`,
      ),
      index('comment_application_idx').on(
        t.applicationId,
        t.createdAt.desc().nullsFirst(),
        t.id.desc().nullsFirst(),
      ),
    ],
  )
  .enableRLS();

const textBody = (body: AnyPgColumn, max: number) =>
  sql`${body} IS NULL OR length(${body}) BETWEEN 1 AND ${sql.raw(String(max))}`;

export const commentRevision = app
  .table(
    'comment_revision',
    {
      commentId: uuid('comment_id')
        .notNull()
        .references(() => comment.id, { onDelete: 'restrict' }),
      revisionNo: integer('revision_no').notNull(),
      body: text('body'),
      writtenAt: instant('written_at').notNull(),
      purgedAt: instant('purged_at'),
    },
    (t) => [
      primaryKey({ columns: [t.commentId, t.revisionNo] }),
      check('comment_revision_no_chk', sql`${t.revisionNo} > 0`),
      check(
        'comment_revision_purged_chk',
        sql`(${t.body} IS NULL) = (${t.purgedAt} IS NOT NULL)`,
      ),
      check('comment_revision_body_chk', textBody(t.body, COMMENT_BODY_MAX)),
    ],
  )
  .enableRLS();

export const commentRevisionPiiColumns = [
  'body',
] as const satisfies readonly (keyof typeof commentRevision.$inferSelect)[];

export const commentMention = app
  .table(
    'comment_mention',
    {
      commentId: uuid('comment_id')
        .notNull()
        .references(() => comment.id, { onDelete: 'restrict' }),
      userId: userRef('user_id').notNull(),
      addedAt: instant('added_at').notNull(),
      removedAt: instant('removed_at'),
    },
    (t) => [
      primaryKey({ columns: [t.commentId, t.userId] }),
      index('comment_mention_user_idx').on(
        t.userId,
        t.addedAt.desc().nullsFirst(),
      ),
    ],
  )
  .enableRLS();

export const privateNote = app
  .table(
    'private_note',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      candidateId: uuid('candidate_id')
        .notNull()
        .references(() => candidate.id, { onDelete: 'restrict' }),
      authorId: userRef('author_id').notNull(),
      body: text('body'),
      version: version(),
      ...timestamps(),
      deletedAt: instant('deleted_at'),
      purgedAt: instant('purged_at'),
    },
    (t) => [
      check('private_note_version_chk', sql`${t.version} > 0`),
      check(
        'private_note_purged_chk',
        sql`(${t.body} IS NULL) = (${t.purgedAt} IS NOT NULL)`,
      ),
      check('private_note_body_chk', textBody(t.body, PRIVATE_NOTE_BODY_MAX)),
      index('private_note_author_idx')
        .on(
          t.authorId,
          t.candidateId,
          t.createdAt.desc().nullsFirst(),
          t.id.desc().nullsFirst(),
        )
        .where(sql`${t.deletedAt} IS NULL`),
      index('private_note_candidate_idx').on(t.candidateId),
    ],
  )
  .enableRLS();

export const privateNotePiiColumns = [
  'body',
] as const satisfies readonly (keyof typeof privateNote.$inferSelect)[];

export const polygraphLocation = app
  .table(
    'polygraph_location',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      name: text('name').notNull(),
      city: text('city').notNull(),
      address: text('address').notNull(),
      directions: text('directions'),
      isActive: boolean('is_active').notNull().default(true),
      version: version(),
      ...timestamps(),
    },
    (t) => [
      uniqueIndex('polygraph_location_name_uq').on(sql`lower(${t.name})`),
      check('polygraph_location_version_chk', sql`${t.version} > 0`),
    ],
  )
  .enableRLS();

const openPolygraph = (status: AnyPgColumn) =>
  sql`${status} IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED')`;

export const polygraph = app
  .table(
    'polygraph',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      attemptNo: smallint('attempt_no').notNull(),
      status: text('status', { enum: POLYGRAPH_STATUSES })
        .notNull()
        .default('UNASSIGNED'),
      hrUserId: userRef('hr_user_id'),
      locationId: uuid('location_id').references(() => polygraphLocation.id, {
        onDelete: 'restrict',
      }),
      city: text('city'),
      address: text('address'),
      directions: text('directions'),
      scheduledAt: instant('scheduled_at'),
      rescheduledAt: instant('rescheduled_at'),
      noShowComment: text('no_show_comment'),
      reviewedBy: userRef('reviewed_by'),
      reviewedAt: instant('reviewed_at'),
      reviewComment: text('review_comment'),
      cancelledAt: instant('cancelled_at'),
      ...timestamps(),
    },
    (t) => [
      unique('polygraph_attempt_uq').on(t.applicationId, t.attemptNo),
      check('polygraph_attempt_chk', sql`${t.attemptNo} > 0`),
      check(
        'polygraph_status_chk',
        sql`${t.status} IN ('UNASSIGNED','ASSIGNED','SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED','PASSED','FAILED','NOT_CONFIRMED','CANCELLED')`,
      ),
      check(
        'polygraph_hr_chk',
        sql`${t.status} IN ('UNASSIGNED','CANCELLED') OR ${t.hrUserId} IS NOT NULL`,
      ),
      check(
        'polygraph_scheduled_chk',
        sql`${t.status} IN ('UNASSIGNED','ASSIGNED','CANCELLED') OR ${t.scheduledAt} IS NOT NULL`,
      ),
      check(
        'polygraph_place_chk',
        sql`${t.status} NOT IN ('SCHEDULED','NO_SHOW','PENDING_REVIEW','RESULT_RETURNED') OR (${t.city} IS NOT NULL AND ${t.address} IS NOT NULL)`,
      ),
      uniqueIndex('polygraph_one_open_attempt_uq')
        .on(t.applicationId)
        .where(openPolygraph(t.status)),
      index('statistics_polygraph_reviewed_idx')
        .on(t.reviewedAt)
        .where(sql`${t.status} in ('PASSED','FAILED')`),
      index('polygraph_open_hr_idx')
        .on(t.hrUserId)
        .where(openPolygraph(t.status)),
      index('polygraph_open_status_idx')
        .on(t.status)
        .where(openPolygraph(t.status)),
      index('polygraph_scheduled_idx')
        .on(t.scheduledAt)
        .where(
          sql`${t.scheduledAt} IS NOT NULL AND ${t.status} <> 'CANCELLED'`,
        ),
    ],
  )
  .enableRLS();

export const polygraphPiiColumns = [
  'city',
  'address',
  'directions',
  'noShowComment',
  'reviewComment',
] as const satisfies readonly (keyof typeof polygraph.$inferSelect)[];

export const polygraphResult = app
  .table(
    'polygraph_result',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      polygraphId: uuid('polygraph_id')
        .notNull()
        .references(() => polygraph.id, { onDelete: 'restrict' }),
      revisionNo: smallint('revision_no').notNull(),
      outcome: text('outcome', { enum: POLYGRAPH_OUTCOMES }).notNull(),
      comment: text('comment'),
      fileId: uuid('file_id')
        .notNull()
        .references(() => fileObject.id, { onDelete: 'restrict' }),
      recordedBy: userRef('recorded_by').notNull(),
      recordedAt: instant('recorded_at').notNull(),
      returnedBy: userRef('returned_by'),
      returnedAt: instant('returned_at'),
      returnComment: text('return_comment'),
    },
    (t) => [
      unique('polygraph_result_revision_uq').on(t.polygraphId, t.revisionNo),
      check('polygraph_result_revision_chk', sql`${t.revisionNo} > 0`),
      check(
        'polygraph_result_outcome_chk',
        sql`${t.outcome} IN ('PASS','FAIL')`,
      ),
      check(
        'polygraph_result_returned_chk',
        sql`(${t.returnedAt} IS NULL) = (${t.returnedBy} IS NULL) AND (${t.returnComment} IS NULL OR ${t.returnedAt} IS NOT NULL)`,
      ),
      index('polygraph_result_file_idx').on(t.fileId),
    ],
  )
  .enableRLS();

export const polygraphResultPiiColumns = [
  'comment',
  'returnComment',
] as const satisfies readonly (keyof typeof polygraphResult.$inferSelect)[];

export const offerTemplate = app
  .table(
    'offer_template',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      name: text('name').notNull(),
      body: jsonb('body').$type<Record<string, unknown>>().notNull(),
      companyName: text('company_name').notNull(),
      signerTitle: text('signer_title').notNull(),
      version: version(),
      isActive: boolean('is_active').notNull().default(true),
      createdBy: userRef('created_by').notNull(),
      updatedBy: userRef('updated_by').notNull(),
      ...timestamps(),
    },
    (t) => [
      uniqueIndex('offer_template_name_uq').on(sql`lower(${t.name})`),
      uniqueIndex('offer_template_active_uq')
        .on(t.isActive)
        .where(sql`${t.isActive}`),
      check('offer_template_body_chk', sql`jsonb_typeof(${t.body}) = 'object'`),
      check('offer_template_version_chk', sql`${t.version} > 0`),
    ],
  )
  .enableRLS();

export const offer = app
  .table(
    'offer',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      versionNo: smallint('version_no').notNull(),
      status: text('status', { enum: OFFER_STATUSES })
        .notNull()
        .default('DRAFT'),
      createdBy: userRef('created_by').notNull(),
      ...timestamps(),
      salaryAmountMinor: bigint('salary_amount_minor', { mode: 'bigint' }),
      salaryCurrency: char('salary_currency', {
        length: 3,
        enum: VACANCY_SALARY_CURRENCIES,
      }).notNull(),
      grossNet: text('gross_net', { enum: OFFER_GROSS_NET }).notNull(),
      payPeriod: text('pay_period', { enum: OFFER_PAY_PERIODS }).notNull(),
      startDate: date('start_date').notNull(),
      probationDays: smallint('probation_days').notNull(),
      additionalTerms: text('additional_terms'),
      letterFileId: uuid('letter_file_id').references(() => fileObject.id, {
        onDelete: 'restrict',
      }),
      templateId: uuid('template_id').references(() => offerTemplate.id, {
        onDelete: 'restrict',
      }),
      templateVersion: integer('template_version'),
      signerId: userRef('signer_id'),
      signerName: text('signer_name'),
      preparedBy: userRef('prepared_by'),
      preparedAt: instant('prepared_at'),
      letterDate: date('letter_date'),
      validityDays: smallint('validity_days'),
      validThrough: date('valid_through'),
      validUntil: instant('valid_until'),
      sentBy: userRef('sent_by'),
      sentAt: instant('sent_at'),
      answeredOn: date('answered_on'),
      confirmedStartDate: date('confirmed_start_date'),
      acceptedAt: instant('accepted_at'),
      declinedAt: instant('declined_at'),
      declineReasonCode: text('decline_reason_code').references(
        () => rejectionReason.code,
        { onDelete: 'restrict' },
      ),
      declineComment: text('decline_comment'),
      outcomeRecordedBy: userRef('outcome_recorded_by'),
      expiredAt: instant('expired_at'),
      supersededAt: instant('superseded_at'),
      supersededBy: userRef('superseded_by'),
      supersededCause: text('superseded_cause', {
        enum: OFFER_SUPERSEDED_CAUSES,
      }),
      supersededComment: text('superseded_comment'),
      purgedAt: instant('purged_at'),
    },
    (t) => [
      unique('offer_application_version_uq').on(t.applicationId, t.versionNo),
      check(
        'offer_status_chk',
        sql`${t.status} IN (${sqlList(OFFER_STATUSES)})`,
      ),
      check('offer_version_no_chk', sql`${t.versionNo} >= 1`),
      check('offer_salary_amount_chk', sql`${t.salaryAmountMinor} > 0`),
      check(
        'offer_salary_present_chk',
        sql`${t.salaryAmountMinor} IS NOT NULL OR ${t.purgedAt} IS NOT NULL`,
      ),
      check(
        'offer_currency_chk',
        sql`${t.salaryCurrency} IN (${sqlList(VACANCY_SALARY_CURRENCIES)})`,
      ),
      check(
        'offer_gross_net_chk',
        sql`${t.grossNet} IN (${sqlList(OFFER_GROSS_NET)})`,
      ),
      check(
        'offer_pay_period_chk',
        sql`${t.payPeriod} IN (${sqlList(OFFER_PAY_PERIODS)})`,
      ),
      check(
        'offer_probation_days_chk',
        sql`${t.probationDays} BETWEEN ${sql.raw(String(OFFER_PROBATION_DAYS_MIN))} AND ${sql.raw(String(OFFER_PROBATION_DAYS_MAX))}`,
      ),
      check(
        'offer_additional_terms_chk',
        sql`length(${t.additionalTerms}) <= ${sql.raw(String(OFFER_ADDITIONAL_TERMS_MAX))}`,
      ),
      check(
        'offer_comment_chk',
        sql`length(${t.declineComment}) <= ${sql.raw(String(OFFER_COMMENT_MAX))} AND length(${t.supersededComment}) <= ${sql.raw(String(OFFER_COMMENT_MAX))}`,
      ),
      check(
        'offer_letter_chk',
        sql`num_nonnulls(${t.letterFileId}, ${t.templateId}, ${t.templateVersion}, ${t.signerId}, ${t.signerName}, ${t.preparedBy}, ${t.preparedAt}) IN (0, 7)`,
      ),
      check(
        'offer_term_chk',
        sql`num_nonnulls(${t.letterDate}, ${t.validityDays}, ${t.validThrough}, ${t.validUntil}) IN (0, 4) AND ${t.validThrough} >= ${t.letterDate}`,
      ),
      check(
        'offer_sent_chk',
        sql`${t.status} NOT IN ('SENT','ACCEPTED','DECLINED','EXPIRED') OR num_nulls(${t.sentAt}, ${t.sentBy}, ${t.letterFileId}, ${t.letterDate}) = 0`,
      ),
      check(
        'offer_accepted_chk',
        sql`${t.status} <> 'ACCEPTED' OR num_nulls(${t.acceptedAt}, ${t.confirmedStartDate}, ${t.answeredOn}) = 0`,
      ),
      check(
        'offer_declined_chk',
        sql`${t.status} <> 'DECLINED' OR num_nulls(${t.declinedAt}, ${t.declineReasonCode}) = 0`,
      ),
      check(
        'offer_expired_chk',
        sql`${t.status} <> 'EXPIRED' OR ${t.expiredAt} IS NOT NULL`,
      ),
      check(
        'offer_superseded_chk',
        sql`${t.status} <> 'SUPERSEDED' OR (${t.supersededAt} IS NOT NULL AND ${t.supersededCause} IS NOT NULL)`,
      ),
      check(
        'offer_superseded_cause_chk',
        sql`${t.supersededCause} IN (${sqlList(OFFER_SUPERSEDED_CAUSES)})`,
      ),
      uniqueIndex('offer_one_draft_uq')
        .on(t.applicationId)
        .where(sql`${t.status} = 'DRAFT'`),
      uniqueIndex('offer_one_sent_uq')
        .on(t.applicationId)
        .where(sql`${t.status} = 'SENT'`),
      uniqueIndex('offer_one_accepted_uq')
        .on(t.applicationId)
        .where(sql`${t.status} = 'ACCEPTED'`),
      index('statistics_offer_sent_idx')
        .on(t.sentAt, t.applicationId)
        .where(sql`${t.sentAt} is not null`),
      index('statistics_offer_accepted_idx')
        .on(t.acceptedAt, t.applicationId)
        .where(sql`${t.status} = 'ACCEPTED'`),
      index('offer_expiry_idx')
        .on(t.validUntil, t.id)
        .where(sql`${t.status} = 'SENT'`),
      index('offer_letter_file_idx')
        .on(t.letterFileId)
        .where(sql`${t.letterFileId} IS NOT NULL`),
    ],
  )
  .enableRLS();

export const offerPiiColumns = [
  'salaryAmountMinor',
  'additionalTerms',
  'declineComment',
  'supersededComment',
] as const satisfies readonly (keyof typeof offer.$inferSelect)[];

export const probation = app
  .table(
    'probation',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id')
        .notNull()
        .references(() => application.id, { onDelete: 'restrict' }),
      offerId: uuid('offer_id').references(() => offer.id, {
        onDelete: 'restrict',
      }),
      startDate: date('start_date').notNull(),
      probationDays: smallint('probation_days').notNull(),
      plannedEndDate: date('planned_end_date').notNull(),
      status: text('status', { enum: ['ACTIVE', 'PASSED', 'FAILED'] })
        .notNull()
        .default('ACTIVE'),
      actualEndDate: date('actual_end_date'),
      passedByOverride: boolean('passed_by_override').notNull().default(false),
      failReasonCode: text('fail_reason_code').references(
        () => rejectionReason.code,
        { onDelete: 'restrict' },
      ),
      closedAt: instant('closed_at'),
      closedBy: userRef('closed_by'),
      createdBy: userRef('created_by').notNull(),
      ...timestamps(),
    },
    (t) => [
      unique('probation_application_uq').on(t.applicationId),
      check(
        'probation_days_chk',
        sql`${t.probationDays} BETWEEN ${sql.raw(String(OFFER_PROBATION_DAYS_MIN))} AND ${sql.raw(String(OFFER_PROBATION_DAYS_MAX))}`,
      ),
      check(
        'probation_planned_end_chk',
        sql`${t.plannedEndDate} = ${t.startDate} + ${t.probationDays} - 1`,
      ),
      check(
        'probation_status_chk',
        sql`${t.status} IN ('ACTIVE','PASSED','FAILED')`,
      ),
      check(
        'probation_closed_chk',
        sql`(${t.status} = 'ACTIVE') = (${t.actualEndDate} IS NULL) AND (${t.status} = 'ACTIVE') = (${t.closedAt} IS NULL) AND (${t.status} = 'ACTIVE') = (${t.closedBy} IS NULL)`,
      ),
      check(
        'probation_actual_end_chk',
        sql`${t.actualEndDate} BETWEEN ${t.startDate} AND ${t.plannedEndDate}`,
      ),
      check(
        'probation_fail_reason_chk',
        sql`(${t.status} = 'FAILED') = (${t.failReasonCode} IS NOT NULL)`,
      ),
      check(
        'probation_override_chk',
        sql`NOT ${t.passedByOverride} OR ${t.status} = 'PASSED'`,
      ),
      index('statistics_probation_start_idx').on(t.startDate, t.applicationId),
      index('statistics_probation_passed_idx')
        .on(t.actualEndDate, t.applicationId)
        .where(sql`${t.status} = 'PASSED'`),
      index('probation_active_end_idx')
        .on(t.plannedEndDate, t.applicationId)
        .where(sql`${t.status} = 'ACTIVE'`),
      index('probation_failed_closed_idx')
        .on(t.closedAt, t.applicationId)
        .where(sql`${t.status} = 'FAILED'`),
    ],
  )
  .enableRLS();

export const bonusChange = app
  .table(
    'bonus_change',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      verticalId: uuid('vertical_id').notNull(),
      positionId: uuid('position_id'),
      vacancyId: uuid('vacancy_id'),
      mode: text('mode', { enum: BONUS_CHANGE_MODES }).notNull(),
      amountMinor: bigint('amount_minor', { mode: 'bigint' }),
      scheme: text('scheme', { enum: BONUS_SCHEMES }),
      baseOverride: boolean('base_override').notNull(),
      baseAmountMinor: bigint('base_amount_minor', { mode: 'bigint' }),
      baseScheme: text('base_scheme', { enum: BONUS_SCHEMES }),
      reason: text('reason').notNull(),
      correctsId: uuid('corrects_id'),
      status: text('status', { enum: BONUS_CHANGE_STATUSES }).notNull(),
      requestedBy: uuid('requested_by')
        .notNull()
        .references(() => appUser.id, { onDelete: 'restrict' }),
      requestedAt: instant('requested_at').notNull(),
      decidedBy: uuid('decided_by').references(() => appUser.id, {
        onDelete: 'restrict',
      }),
      decidedAt: instant('decided_at'),
      declineReason: text('decline_reason'),
    },
    (t) => [
      unique('bonus_change_id_vacancy_uq').on(t.id, t.vacancyId),
      foreignKey({
        name: 'bonus_change_position_fk',
        columns: [t.positionId, t.verticalId],
        foreignColumns: [position.id, position.verticalId],
      }).onDelete('restrict'),
      foreignKey({
        name: 'bonus_change_vacancy_fk',
        columns: [t.vacancyId, t.verticalId],
        foreignColumns: [vacancy.id, vacancy.verticalId],
      }).onDelete('restrict'),
      foreignKey({
        name: 'bonus_change_corrects_fk',
        columns: [t.correctsId, t.vacancyId],
        foreignColumns: [t.id, t.vacancyId],
      }).onDelete('restrict'),
      check(
        'bonus_change_target_chk',
        sql`num_nonnulls(${t.positionId}, ${t.vacancyId}) = 1`,
      ),
      check(
        'bonus_change_mode_chk',
        sql`${t.mode} IN (${sqlList(BONUS_CHANGE_MODES)}) and (${t.mode} <> 'INHERIT' or ${t.vacancyId} is not null)`,
      ),
      check(
        'bonus_change_set_amount_chk',
        sql`(${t.mode} = 'SET') = (${t.amountMinor} is not null)`,
      ),
      check('bonus_change_amount_chk', bonusAmountRule(t.amountMinor)),
      check('bonus_change_base_amount_chk', bonusAmountRule(t.baseAmountMinor)),
      check(
        'bonus_change_scheme_chk',
        sql`${t.scheme} is null or (${t.scheme} IN (${sqlList(BONUS_SCHEMES)}) and ${t.positionId} is not null)`,
      ),
      check(
        'bonus_change_base_scheme_chk',
        sql`${t.baseScheme} IN (${sqlList(BONUS_SCHEMES)})`,
      ),
      check(
        'bonus_change_reason_chk',
        sql`length(trim(${t.reason})) > 0 and length(${t.reason}) <= ${sql.raw(String(BONUS_REASON_MAX))}`,
      ),
      check(
        'bonus_change_corrects_chk',
        sql`${t.correctsId} is null or (${t.vacancyId} is not null and ${t.correctsId} <> ${t.id})`,
      ),
      check(
        'bonus_change_decline_reason_chk',
        sql`length(trim(${t.declineReason})) > 0 and length(${t.declineReason}) <= ${sql.raw(String(BONUS_REASON_MAX))}`,
      ),
      check(
        'bonus_change_status_chk',
        sql`${t.status} IN (${sqlList(BONUS_CHANGE_STATUSES)})`,
      ),
      check(
        'bonus_change_decided_chk',
        sql`(${t.status} = 'PENDING') = (${t.decidedBy} is null) and (${t.status} = 'PENDING') = (${t.decidedAt} is null)`,
      ),
      check(
        'bonus_change_decline_chk',
        sql`(${t.status} = 'DECLINED') = (${t.declineReason} is not null)`,
      ),
      uniqueIndex('bonus_change_position_pending_uq')
        .on(t.positionId)
        .where(sql`${t.status} = 'PENDING'`),
      uniqueIndex('bonus_change_vacancy_pending_uq')
        .on(t.vacancyId)
        .where(sql`${t.status} = 'PENDING'`),
      index('bonus_change_vacancy_approved_idx')
        .on(t.vacancyId, t.decidedAt.desc())
        .where(sql`${t.status} = 'APPROVED'`),
      index('bonus_change_pending_idx')
        .on(t.requestedAt.desc(), t.id)
        .where(sql`${t.status} = 'PENDING'`),
    ],
  )
  .enableRLS();

export const bonusPart = app
  .table(
    'bonus_part',
    {
      id: uuid('id').primaryKey().defaultRandom(),
      applicationId: uuid('application_id').notNull(),
      verticalId: uuid('vertical_id').notNull(),
      kind: text('kind', { enum: BONUS_PART_KINDS }).notNull(),
      amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
      state: text('state', { enum: BONUS_PART_STATES }).notNull(),
      expectedOn: date('expected_on').notNull(),
      earnedOn: date('earned_on'),
      recipientId: userRef('recipient_id'),
      recipientIsAdmin: boolean('recipient_is_admin').notNull().default(false),
      cancelledAt: instant('cancelled_at'),
      payoutMonth: date('payout_month'),
      paidAt: instant('paid_at'),
      paidBy: userRef('paid_by'),
      ...timestamps(),
    },
    (t) => [
      unique('bonus_part_application_kind_uq').on(t.applicationId, t.kind),
      foreignKey({
        name: 'bonus_part_application_fk',
        columns: [t.applicationId, t.verticalId],
        foreignColumns: [application.id, application.verticalId],
      }).onDelete('restrict'),
      check(
        'bonus_part_kind_chk',
        sql`${t.kind} IN (${sqlList(BONUS_PART_KINDS)})`,
      ),
      check(
        'bonus_part_state_chk',
        sql`${t.state} IN (${sqlList(BONUS_PART_STATES)})`,
      ),
      check('bonus_part_amount_chk', sql`${t.amountMinor} > 0`),
      check(
        'bonus_part_earned_chk',
        sql`(${t.state} IN ('EARNED','PAID')) = (${t.earnedOn} is not null)`,
      ),
      check(
        'bonus_part_recipient_chk',
        sql`(${t.state} = 'PLANNED') = (${t.recipientId} is null)`,
      ),
      check(
        'bonus_part_cancelled_chk',
        sql`(${t.state} = 'CANCELLED') = (${t.cancelledAt} is not null)`,
      ),
      check(
        'bonus_part_paid_chk',
        sql`(${t.state} = 'PAID') = (${t.payoutMonth} is not null) and (${t.state} = 'PAID') = (${t.paidAt} is not null) and (${t.state} = 'PAID') = (${t.paidBy} is not null)`,
      ),
      check(
        'bonus_part_payout_month_chk',
        sql`extract(day from ${t.payoutMonth}) = 1`,
      ),
      check(
        'bonus_part_payer_chk',
        sql`${t.paidBy} is null or ${t.paidBy} is distinct from ${t.recipientId}`,
      ),
      index('bonus_part_earned_idx')
        .on(t.earnedOn.desc().nullsFirst(), t.id)
        .where(sql`${t.state} = 'EARNED'`),
      index('bonus_part_paid_idx')
        .on(t.payoutMonth.desc().nullsFirst(), t.id)
        .where(sql`${t.state} = 'PAID'`),
      index('bonus_part_recipient_idx').on(t.recipientId, t.state, t.id),
      index('bonus_part_vertical_idx').on(t.verticalId, t.state, t.id),
      index('bonus_part_planned_idx')
        .on(t.expectedOn, t.applicationId)
        .where(sql`${t.state} = 'PLANNED'`),
    ],
  )
  .enableRLS();
