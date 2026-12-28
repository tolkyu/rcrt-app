import type messages from '@/messages/uk.json';

type Messages = typeof messages;

export const offerTemplateClientMessages = ({
  common,
  states,
  form,
  richText,
  settings,
  vacancies,
  candidates,
  applications,
}: Messages) => ({
  common,
  states,
  form,
  richText,
  settings: {
    common: settings.common,
    mfaRequired: settings.mfaRequired,
    offerTemplate: settings.offerTemplate,
  },
  vacancies: {
    contentEdit: {
      saved: vacancies.contentEdit.saved,
      errors: vacancies.contentEdit.errors,
    },
  },
  candidates: {
    form: {
      errors: {
        required: candidates.form.errors.required,
        tooLong: candidates.form.errors.tooLong,
      },
    },
  },
  applications: {
    errors: { rateLimited: applications.errors.rateLimited },
  },
});
