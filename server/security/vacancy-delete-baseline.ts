import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { open, seal } from './sealed-token';

const LABEL = 'hiring:vacancy-delete-baseline:v1';
const DIGEST_BYTES = 32;

export interface BaselineApplication {
  readonly id: string;
  readonly version: number;
  readonly candidateId: string;
  readonly ownerId: string;
  readonly stage: string;
  readonly maxStageReached: number;
}

export interface BaselineBinding {
  readonly actorId: string;
  readonly vacancyId: string;
}

const contextOf = ({ actorId, vacancyId }: BaselineBinding) =>
  `${actorId}:${vacancyId}`;

function digestOf(applications: readonly BaselineApplication[]) {
  const state = applications
    .map((row) => [
      row.id,
      row.version,
      row.candidateId,
      row.ownerId,
      row.stage,
      row.maxStageReached,
    ])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return createHash('sha256').update(JSON.stringify(state)).digest();
}

export const sealDeleteBaseline = (
  applications: readonly BaselineApplication[],
  binding: BaselineBinding,
  secret: string,
) => seal(LABEL, contextOf(binding), digestOf(applications), secret);

export function matchesDeleteBaseline(
  token: string,
  applications: readonly BaselineApplication[],
  binding: BaselineBinding,
  secret: string,
): boolean {
  const sealed = open(LABEL, contextOf(binding), DIGEST_BYTES, token, secret);
  return sealed !== null && timingSafeEqual(sealed, digestOf(applications));
}
