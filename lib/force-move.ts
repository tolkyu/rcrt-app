import type { APPLICATION_STAGES } from './candidate-options';

type ApplicationStage = (typeof APPLICATION_STAGES)[number];

export const FORCE_TARGETS = [
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
] as const;
export type ForceTarget = (typeof FORCE_TARGETS)[number];

const PAIRS: Partial<Record<ApplicationStage, readonly ApplicationStage[]>> = {
  NEW: ['SUBMITTED_TO_TL', 'TL_INTERVIEW', 'POLYGRAPH', 'OFFER'],
  IN_WORK: ['TL_INTERVIEW', 'POLYGRAPH', 'OFFER'],
  SUBMITTED_TO_TL: ['POLYGRAPH', 'OFFER'],
  TL_INTERVIEW: ['OFFER'],
  POLYGRAPH: ['OFFER'],
};

export const isForcePair = (from: ApplicationStage, to: ApplicationStage) =>
  PAIRS[from]?.includes(to) ?? false;
