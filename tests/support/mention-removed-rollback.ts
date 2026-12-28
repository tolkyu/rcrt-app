import { OFFER_ROLLBACK } from './offer-rollback';

export const MENTION_REMOVED_ROLLBACK = [
  ...OFFER_ROLLBACK,
  'ALTER TABLE app.comment_mention DROP COLUMN removed_at',
  'REVOKE UPDATE (added_at) ON app.comment_mention FROM app_rw',
];
