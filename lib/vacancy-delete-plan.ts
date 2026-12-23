import { rejectReasonRefusal } from '@/server/domain/pipeline/close-application';
import type {
  DeleteVacancyInput,
  VacancyDeletePreview,
} from './schemas/vacancy-delete';

export type DeleteChoice =
  | { readonly action: 'POOL' }
  | { readonly action: 'MOVE'; readonly targetVacancyId: string }
  | {
      readonly action: 'REJECT';
      readonly reasonCode: string;
      readonly comment: string;
    };

export interface DeleteDraft {
  readonly shared: DeleteChoice;
  readonly custom: boolean;
  readonly overrides: Readonly<Record<string, DeleteChoice>>;
}

export type DeleteBlocker = 'reason' | 'comment' | 'target';

type Reason = VacancyDeletePreview['rejectionReasons'][number];

export const POOL_CHOICE: DeleteChoice = { action: 'POOL' };

export const initialDraft = (): DeleteDraft => ({
  shared: POOL_CHOICE,
  custom: false,
  overrides: {},
});

export const moveOf = (targetVacancyId: string): DeleteChoice => ({
  action: 'MOVE',
  targetVacancyId,
});

export const choiceFor = (draft: DeleteDraft, id: string): DeleteChoice =>
  (draft.custom ? draft.overrides[id] : undefined) ?? draft.shared;

export const decidable = (preview: VacancyDeletePreview) =>
  preview.applications.filter(({ decidable: flag }) => flag);

export const readOnly = (preview: VacancyDeletePreview) =>
  preview.applications.filter(({ decidable: flag }) => !flag);

export function blockerOf(
  preview: VacancyDeletePreview,
  draft: DeleteDraft,
): DeleteBlocker | null {
  const reasons = new Map(preview.rejectionReasons.map((r) => [r.code, r]));
  for (const { id } of decidable(preview)) {
    const choice = choiceFor(draft, id);
    if (choice.action === 'POOL') continue;
    if (choice.action === 'MOVE') {
      if (!preview.moveTargets.some(({ id }) => id === choice.targetVacancyId))
        return 'target';
      continue;
    }
    const reason: Reason | undefined = reasons.get(choice.reasonCode);
    const refused = rejectReasonRefusal(
      {
        exists: reason !== undefined,
        active: reason !== undefined,
        requiresComment: reason?.requiresComment ?? false,
      },
      choice.comment.trim() || undefined,
    );
    if (refused) return refused.code === 'required' ? 'comment' : 'reason';
  }
  return null;
}

export function dropGoneTargets(
  draft: DeleteDraft,
  targets: VacancyDeletePreview['moveTargets'],
): DeleteDraft {
  const offered = new Set(targets.map(({ id }) => id));
  const keep = (choice: DeleteChoice): DeleteChoice =>
    choice.action === 'MOVE' && !offered.has(choice.targetVacancyId)
      ? moveOf('')
      : choice;
  return {
    ...draft,
    shared: keep(draft.shared),
    overrides: Object.fromEntries(
      Object.entries(draft.overrides).map(([id, choice]) => [id, keep(choice)]),
    ),
  };
}

export function toDeleteBody(
  preview: VacancyDeletePreview,
  draft: DeleteDraft,
): DeleteVacancyInput {
  return {
    expectedVersion: preview.vacancyVersion,
    baseline: preview.baseline,
    readOnlyApplications: readOnly(preview).map((application) => ({
      applicationId: application.id,
      expectedVersion: application.version,
    })),
    applications: decidable(preview).map((application) => {
      const choice = choiceFor(draft, application.id);
      const comment =
        choice.action === 'REJECT' ? choice.comment.trim() : undefined;
      return {
        applicationId: application.id,
        expectedVersion: application.version,
        decision:
          choice.action === 'REJECT'
            ? {
                action: 'REJECT',
                reasonCode: choice.reasonCode,
                ...(comment ? { comment } : {}),
              }
            : choice,
      };
    }),
  };
}
