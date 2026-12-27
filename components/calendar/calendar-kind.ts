import { Activity, Phone, Video } from 'lucide-react';

export const KIND_STYLE = {
  SCREENING: {
    stage: 'IN_WORK',
    icon: Phone,
    accent: 'bg-stage-in-work',
    tile: 'bg-stage-in-work-bg text-stage-in-work-fg',
  },
  TL_INTERVIEW: {
    stage: 'TL_INTERVIEW',
    icon: Video,
    accent: 'bg-stage-interview',
    tile: 'bg-stage-interview-bg text-stage-interview-fg',
  },
  POLYGRAPH: {
    stage: 'POLYGRAPH',
    icon: Activity,
    accent: 'bg-stage-polygraph',
    tile: 'bg-stage-polygraph-bg text-stage-polygraph-fg',
  },
} as const;
