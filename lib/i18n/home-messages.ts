import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const teamLeadHomeMessages = ({
  applications,
  candidates,
  common,
  dashboard,
  form,
  states,
}: Messages) => ({
  applications: { pipeline: applications.pipeline },
  candidates: { stages: candidates.stages },
  common,
  dashboard,
  form,
  states,
});

export const polygraphQueueMessages = ({
  applications,
  common,
  dashboard,
  states,
}: Messages) => ({
  applications: {
    polygraph: {
      loadError: applications.polygraph.loadError,
      states: applications.polygraph.states,
    },
  },
  common,
  dashboard,
  states,
});
