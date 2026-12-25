import { MENTION_REMOVED_ROLLBACK } from './mention-removed-rollback';

export const POLYGRAPH_ROLLBACK = [
  ...MENTION_REMOVED_ROLLBACK,
  'DROP TABLE app.polygraph_result, app.polygraph, app.polygraph_location',
  'DROP FUNCTION app.guard_polygraph_closed()',
];
