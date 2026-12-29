import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const bonusClientMessages = ({
  bonus,
  positions,
  common,
  states,
  form,
  settings,
  vacancies,
  applications,
  dashboard,
}: Messages) => ({
  bonus,
  positions,
  common,
  states,
  form,
  settings: {
    common: settings.common,
    mfaRequired: settings.mfaRequired,
    polygraphPlaces: {
      edit: settings.polygraphPlaces.edit,
      actionLabel: settings.polygraphPlaces.actionLabel,
      dialog: { unchanged: settings.polygraphPlaces.dialog.unchanged },
    },
  },
  applications: {
    routing: { vacancyClosed: applications.routing.vacancyClosed },
  },
  dashboard: { tasks: { showMore: dashboard.tasks.showMore } },
  vacancies: {
    team: {
      assignDialog: { search: vacancies.team.assignDialog.search },
    },
    draft: {
      close: { error: { network: vacancies.draft.close.error.network } },
    },
  },
});
