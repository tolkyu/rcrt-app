export const BONUS_ROLLBACK = [
  'DROP TRIGGER application_bonus_guard ON app.application',
  'DROP FUNCTION app.application_bonus_guard()',
  'DROP TRIGGER app_setting_bonus_launch_guard ON app.app_setting',
  'DROP FUNCTION app.app_setting_bonus_launch_guard()',
  'ALTER TABLE app.application DROP COLUMN bonus_amount_minor CASCADE, DROP COLUMN bonus_scheme CASCADE, DROP COLUMN bonus_fixed_at CASCADE',
  'ALTER TABLE app.app_setting DROP COLUMN bonus_launched_at, DROP COLUMN bonus_launch_xid',
  'DROP TABLE app.bonus_change',
  'DROP FUNCTION app.bonus_change_guard()',
  'DROP FUNCTION app.bonus_change_decided_at_guard()',
  'ALTER TABLE app.position DROP COLUMN bonus_amount_minor CASCADE, DROP COLUMN bonus_scheme CASCADE',
  'ALTER TABLE app.vacancy DROP COLUMN bonus_override CASCADE, DROP COLUMN bonus_amount_minor CASCADE',
];
