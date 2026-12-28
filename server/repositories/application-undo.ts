import { VACANCY_DELETED_REASON } from '../domain/vacancy-delete/plan';

export const SYSTEM_CLOSE_REASONS: readonly string[] = [VACANCY_DELETED_REASON];

export function isSystemRejectionReason(code: string | null): boolean {
  return code !== null && SYSTEM_CLOSE_REASONS.includes(code);
}
