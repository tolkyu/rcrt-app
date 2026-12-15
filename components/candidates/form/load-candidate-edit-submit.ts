import { loadCandidateSend } from '@/lib/candidate-form-load';
import { retried } from '@/lib/vacancy-form-load';

const importEditResults = () => import('./candidate-edit-results');

export type CandidateEditResultsModule = Awaited<
  ReturnType<typeof importEditResults>
>;

export const loadCandidateEditSubmit = () =>
  Promise.all([loadCandidateSend(), retried(importEditResults)]);
