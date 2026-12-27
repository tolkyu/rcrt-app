import { INTERVIEW_KINDS } from './interview-options';

export const CALENDAR_KINDS = [...INTERVIEW_KINDS, 'POLYGRAPH'] as const;
export const CALENDAR_MAX_DAYS = 42;
export const CALENDAR_ROW_CAP = 500;
export const CALENDAR_DATE_MIN = '2000-01-01';
export const CALENDAR_DATE_MAX = '2100-12-31';
export const CALENDAR_FILE_NAME = 'interview.ics';
export const POLYGRAPH_CALENDAR_FILE_NAME = 'polygraph.ics';
