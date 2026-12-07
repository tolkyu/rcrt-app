import { z } from 'zod';
import { ACTIVE_APPLICATION_STAGES } from './candidate-options';
import type { CandidateCard } from './schemas/candidate-card';
import { uuid } from './schemas/uuid';

type Application = CandidateCard['applications'][number];
export const STEPPER_STAGES = [
  ...ACTIVE_APPLICATION_STAGES,
  'PROBATION_PASSED',
] as const;
export type Step = {
  stage: (typeof STEPPER_STAGES)[number];
  state: 'done' | 'current' | 'upcoming' | 'closed' | 'skipped';
};

export function selectApplication<T extends Pick<Application, 'id'>>(
  applications: readonly T[],
  requested: string | readonly string[] | null | undefined,
): T | undefined {
  const values = typeof requested === 'string' ? [requested] : requested;
  const parsed = uuid.safeParse(values?.length === 1 ? values[0] : undefined);
  if (!parsed.success) return applications[0];
  const matches = applications.filter(
    (app) => app.id.toLowerCase() === parsed.data,
  );
  return matches.length === 1 ? matches[0] : applications[0];
}

export function stepperSteps({
  stage,
  reachedStage,
}: Pick<Application, 'stage' | 'reachedStage'>): Step[] {
  const current = STEPPER_STAGES.findIndex((step) => step === stage);
  const focus =
    current >= 0
      ? current
      : STEPPER_STAGES.findIndex((step) => step === reachedStage);
  return STEPPER_STAGES.map((step, index): Step => {
    if (focus < 0) return { stage: step, state: 'skipped' };
    if (index < focus) return { stage: step, state: 'done' };
    if (index > focus)
      return { stage: step, state: current >= 0 ? 'upcoming' : 'skipped' };
    return { stage: step, state: current >= 0 ? 'current' : 'closed' };
  });
}

export function focusedStep(steps: readonly Step[]): number | undefined {
  const index = steps.findIndex(
    (step) => step.state === 'current' || step.state === 'closed',
  );
  return index < 0 ? undefined : index;
}

export function probationProgress(
  application: Pick<Application, 'stage' | 'probation'>,
): Application['probation'] {
  return application.stage === 'PROBATION' ? application.probation : undefined;
}

const unsafeContact = /\p{Cc}|%[01][\da-f]|%7f/iu;
const emailSchema = z.email({ pattern: z.regexes.html5Email });

export function safeWebUrl(raw: string): string | null {
  if (unsafeContact.test(raw)) return null;
  try {
    const url = new URL(raw.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function mailtoHref(raw: string): string | null {
  if (unsafeContact.test(raw)) return null;
  const email = emailSchema.safeParse(raw.trim());
  return email.success ? `mailto:${encodeURIComponent(email.data)}` : null;
}

export function telHref(raw: string): string | null {
  if (unsafeContact.test(raw) || !/^\+?[\d ().-]+$/.test(raw.trim()))
    return null;
  const phone = raw.trim().replace(/[ ().-]/g, '');
  return /^\+?\d{5,15}$/.test(phone) ? `tel:${phone}` : null;
}

export function telegramHref(raw: string): string | null {
  if (unsafeContact.test(raw)) return null;
  const match = /^@?([A-Za-z][A-Za-z0-9_]{4,31})$/.exec(raw.trim());
  return match ? `https://t.me/${match[1]}` : null;
}

export const MAX_SELECTABLE_APPLICATIONS = 100;
