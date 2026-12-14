import { loadCandidateSend } from '@/lib/candidate-form-load';
import { retried } from '@/lib/vacancy-form-load';

const importResults = () => import('./candidate-form-results');

export type CandidateResultsModule = Awaited<ReturnType<typeof importResults>>;

export const loadCandidateSubmit = () =>
  Promise.all([loadCandidateSend(), retried(importResults)]);
