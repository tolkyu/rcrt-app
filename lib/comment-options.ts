export const COMMENT_BODY_MAX = 2000;
export const PRIVATE_NOTE_BODY_MAX = 2000;
export const COMMENT_PAGE_SIZE = 30;
export const COMMENT_MENTION_MAX = 10;
export const MENTIONABLE_MAX = 10;
export const MENTION_QUERY_MAX = 100;
export const PRIVATE_NOTE_MAX_PER_AUTHOR = 50;
export const COMMENT_ERRORS = {
  mentionsTooMany: 'too_many',
  mentionNotReader: 'not_reader',
  noteLimit: 'PRIVATE_NOTE_LIMIT',
} as const;
