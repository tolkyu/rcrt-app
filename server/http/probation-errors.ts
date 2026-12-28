import {
  PROBATION_FIELD_CODES,
  type ProbationConflictCode,
  type ProbationFieldCode,
} from '../../lib/probation-errors';
import { ConflictError, ValidationError, type DomainError } from './errors';

const isFieldCode = (
  code: ProbationConflictCode | ProbationFieldCode,
): code is ProbationFieldCode => Object.hasOwn(PROBATION_FIELD_CODES, code);

export function probationError(
  code: ProbationConflictCode | ProbationFieldCode,
): DomainError {
  return isFieldCode(code)
    ? new ValidationError([{ path: PROBATION_FIELD_CODES[code], code }], code)
    : new ConflictError(code);
}
