import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { PipelineFailure } from '@/lib/application-pipeline';

export type PipelineApplication = CandidateCard['applications'][number];

export interface PipelineDialogProps {
  candidate: { id: string; fullName: string };
  application: PipelineApplication;
  capture: () => { isCurrent: () => boolean };
  retire: (failure: PipelineFailure) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onDone: () => void;
}
