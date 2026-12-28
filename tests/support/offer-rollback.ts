export const OFFER_ROLLBACK = [
  'DROP TABLE app.offer, app.offer_template',
  'DROP FUNCTION app.guard_offer_version()',
];
