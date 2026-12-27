import type { PolygraphAccess } from './candidate-polygraph';

export interface PolygraphDialogProps {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  version: number;
  access: PolygraphAccess;
  onPending: (
    pending: boolean,
    refusal?: 'onHold' | 'notOpen' | (string & {}),
  ) => void;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
  onCloseAutoFocus: (event: Event) => void;
}
