import type { ProbationView } from '@/lib/schemas/probation';

export function passLabel({ actions, probation }: ProbationView) {
  if (actions.find(({ action }) => action === 'pass')?.commentRequired)
    return 'passOverride';
  return probation?.progress?.phase === 'RUNNING' ? 'passEarly' : 'pass';
}
