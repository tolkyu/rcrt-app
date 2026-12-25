import { POLYGRAPH_ROLLBACK } from './polygraph-rollback';

export const COMMENTS_ROLLBACK = [
  ...POLYGRAPH_ROLLBACK,
  'DROP TABLE app.comment_mention, app.comment_revision, app.comment, app.private_note',
];
