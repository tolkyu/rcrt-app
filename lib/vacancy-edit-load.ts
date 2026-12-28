import { retried } from '@/lib/vacancy-form-load';

const importEdit = () => import('@/lib/vacancy-edit-run');
const importEditFeedback = () =>
  import('@/components/vacancies/edit-form-feedback');

export const loadEditSubmit = () => retried(importEdit);
export const loadEditFeedback = () => retried(importEditFeedback);

export type EditModule = Awaited<ReturnType<typeof importEdit>>;
export type EditFeedbackModule = Awaited<ReturnType<typeof importEditFeedback>>;
