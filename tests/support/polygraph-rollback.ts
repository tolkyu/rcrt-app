export const POLYGRAPH_ROLLBACK = [
  'DROP TABLE app.polygraph_result, app.polygraph, app.polygraph_location',
  'DROP FUNCTION app.guard_polygraph_closed()',
];
