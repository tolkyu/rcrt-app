import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { PipelineFailure } from '@/lib/application-pipeline';
import type { CandidateMessageChange } from '@/lib/candidate-message';

export type PipelineApplication = CandidateCard['applications'][number];

export interface PipelineDialogProps {
  candidate: { id: string; fullName: string };
  application: PipelineApplication;
  capture: () => { isCurrent: () => boolean };
  retire: (failure: PipelineFailure) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onDone: () => void;
  keepRoute?: boolean;
  onCommitted?: () => boolean;
  onWriteFailed?: () => void;
  onMessage?: (change: CandidateMessageChange, version: number) => void;
}
