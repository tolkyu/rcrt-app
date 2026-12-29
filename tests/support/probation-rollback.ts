import { BONUS_ROLLBACK } from './bonus-rollback';

export const PROBATION_ROLLBACK = [
  ...BONUS_ROLLBACK,
  'DROP TRIGGER application_closed_stage_guard ON app.application',
  'DROP FUNCTION app.application_closed_stage_guard()',
  'DROP TABLE app.probation',
  'DROP FUNCTION app.probation_guard()',
  'UPDATE app.application SET closed_reason_code = NULL WHERE closed_reason_code IN (SELECT code FROM app.rejection_reason WHERE sort_order BETWEEN 10 AND 13)',
  'DELETE FROM app.rejection_reason WHERE sort_order BETWEEN 10 AND 13',
  "UPDATE app.rejection_reason SET sort_order = 8 WHERE code = 'OTHER'",
  'ALTER TABLE app.rejection_reason DROP COLUMN offered_in_probation',
];
