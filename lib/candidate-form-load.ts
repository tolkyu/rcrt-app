import { retried } from './vacancy-form-load';

const importSend = () => import('./candidate-form-send');

export const loadCandidateSend = () => retried(importSend);

export type CandidateSendModule = Awaited<ReturnType<typeof importSend>>;
