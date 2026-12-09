import type { CandidateCard } from './schemas/candidate-card';
import { candidateIdParamsSchema } from './schemas/candidate-card';
import { uuid } from './schemas/uuid';

export function canonicalCandidateCardLocation(
  value: string,
  applications: readonly Pick<CandidateCard['applications'][number], 'id'>[],
): string | null {
  if (/\p{Cc}|\\/u.test(value)) return null;
  const target = value.split('#', 1)[0] ?? '';
  const question = target.indexOf('?');
  const pathname = question < 0 ? target : target.slice(0, question);
  const match = /^\/candidates\/([^/]+)\/?$/.exec(pathname);
  const candidate = candidateIdParamsSchema.safeParse({
    candidateId: match?.[1],
  });
  if (!candidate.success) return null;
  const base = `/candidates/${candidate.data.candidateId}`;
  const values = new URLSearchParams(
    question < 0 ? '' : target.slice(question),
  ).getAll('app');
  const app = uuid.safeParse(values.length === 1 ? values[0] : undefined);
  if (!app.success) return base;
  const matches = applications.filter(
    (item) => item.id.toLowerCase() === app.data,
  );
  return matches.length === 1 ? `${base}?app=${app.data}` : base;
}

export function candidateCardReturnPath(value: string): string | null {
  const end = value.search(/[?#]/);
  const pathname = end < 0 ? value : value.slice(0, end);
  const match = /^\/candidates\/([^/]+)\/?$/.exec(pathname);
  const candidate = candidateIdParamsSchema.safeParse({
    candidateId: match?.[1],
  });
  return candidate.success ? `/candidates/${candidate.data.candidateId}` : null;
}
