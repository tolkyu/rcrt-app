export const ROUTING_ROLLBACK = [
  'DROP INDEX app.application_routed_from_uq, app.application_tl_rejection_idx, app.application_handover_offer_idx',
  'ALTER TABLE app.application DROP CONSTRAINT application_routed_handover_chk, DROP COLUMN handover_offer',
  'ALTER TABLE app.vacancy DROP COLUMN tl_priority_override',
  'REVOKE UPDATE (routed) ON app.application FROM app_rw',
];
