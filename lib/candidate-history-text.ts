import { DATE_TIME } from './format';
import {
  probationDates,
  probationSentence,
  type CandidatesTranslate as Translate,
} from './probation-history-text';
import type { CandidateHistoryEvent } from './schemas/candidate-card';
import { vacancyMovedMessage } from './vacancy-moved-text';

const HISTORY_FIELDS = [
  'fullName',
  'email',
  'phone',
  'telegram',
  'linkedinUrl',
  'portfolioUrls',
  'location',
  'currentCompany',
  'currentTitle',
  'expectedSalary',
  'tags',
  'sourceChannel',
  'summary',
] as const;

const OFFER_TEXT_KEYS = {
  'offer.drafted': 'offerDrafted',
  'offer.updated': 'offerUpdated',
  'offer.letter_prepared': 'offerLetterPrepared',
  'offer.sent': 'offerSent',
  'offer.accepted': 'offerAccepted',
  'offer.declined': 'offerDeclined',
  'offer.expired': 'offerExpired',
  'offer.superseded': 'offerSuperseded',
} as const;

const interviewTime = new Intl.DateTimeFormat('uk-UA', {
  ...DATE_TIME,
  timeZone: 'Europe/Kyiv',
});

type StageChange = Extract<
  CandidateHistoryEvent,
  { type: 'application.stage_changed' }
>['data'] &
  object;

function describeStageChange(data: StageChange, t: Translate): string {
  switch (data.via) {
    case 'START_SCREENING':
      return t('history.events.stageStartScreening');
    case 'SUBMIT_TO_TL':
      return t('history.events.stageSubmitted');
    case 'TL_DECLINE':
      return t(
        data.onBehalf
          ? 'history.events.stageTlDeclineOnBehalf'
          : 'history.events.stageTlDecline',
      );
    case 'UNDO_REJECT':
      return t('history.events.stageUndoReject', {
        to: t(`stages.${data.to}`),
      });
    case 'MOVE_BACK':
    case 'SCHEDULE_TL_INTERVIEW':
    case 'TL_INTERVIEW_PASS':
    case 'TL_INTERVIEW_REJECT':
    case 'POLYGRAPH_REVIEW':
    case 'CONFIRM_FIRST_DAY':
    case 'FIRST_DAY_NO_SHOW':
    case 'PROBATION_PASS':
    case 'PROBATION_FAIL':
    case 'PROBATION_UNDO':
    case undefined:
      if (data.via === 'FIRST_DAY_NO_SHOW')
        return t('history.events.firstDayNoShow');
      if (data.via === 'MOVE_BACK' && data.to === 'IN_WORK')
        return t('history.events.stageMovedBack');
      return t('history.events.stageChanged', {
        from: t(`stages.${data.from}`),
        to: t(`stages.${data.to}`),
      });
    default: {
      const unreachable: never = data.via;
      return unknownHistoryEvent(unreachable, t);
    }
  }
}

export function describeHistoryEvent(
  event: CandidateHistoryEvent | undefined,
  t: Translate,
): string {
  if (!event) return t('history.events.unknown');
  switch (event.type) {
    case 'offer.drafted':
    case 'offer.updated':
    case 'offer.letter_prepared':
    case 'offer.sent':
    case 'offer.accepted':
    case 'offer.declined':
    case 'offer.expired':
    case 'offer.superseded': {
      const text = t(`history.events.${OFFER_TEXT_KEYS[event.type]}`);
      return event.data?.salaryOutsideRange
        ? t('history.events.offerWithWarning', {
            event: text,
            warning: t('history.events.offerSalaryOutsideRange'),
          })
        : text;
    }
    case 'polygraph.assigned':
      return t('history.events.polygraphAssigned');
    case 'polygraph.scheduled':
      return event.data?.scheduledAt
        ? t('history.events.polygraphScheduled', {
            time: interviewTime.format(new Date(event.data.scheduledAt)),
          })
        : t('history.events.polygraphScheduledBare');
    case 'polygraph.rescheduled':
      return t('history.events.polygraphRescheduled');
    case 'polygraph.no_show':
      return t('history.events.polygraphNoShow');
    case 'polygraph.result_recorded':
      return t('history.events.polygraphResultRecorded');
    case 'polygraph.result_returned':
      return t('history.events.polygraphResultReturned');
    case 'polygraph.reviewed':
      return t('history.events.polygraphReviewed');
    case 'polygraph.retake_requested':
      return t('history.events.polygraphRetakeRequested');
    case 'polygraph.cancelled':
      return t('history.events.polygraphCancelled');
    case 'probation.started':
    case 'probation.passed':
    case 'probation.failed':
    case 'probation.corrected':
    case 'probation.reopened':
      return probationSentence(event.type, event.data, t);
    case 'application.created':
      return event.data
        ? t(`history.events.applicationCreated${event.data.sourceType}`)
        : t('history.events.applicationCreated');
    case 'application.stage_changed':
      return event.data
        ? describeStageChange(event.data, t)
        : t('history.events.stageChangedBare');
    case 'application.force_moved':
      return event.data
        ? t('history.events.forceMoved', {
            from: t(`stages.${event.data.from}`),
            to: t(`stages.${event.data.to}`),
          })
        : t('history.events.forceMovedBare');
    case 'interview.scheduled':
      if (!event.data) return t('history.events.interviewScheduledBare');
      if (event.data.kind === 'SCREENING')
        return t('history.events.interviewScheduled');
      return event.data.scheduledAt
        ? t('history.events.interviewTlScheduled', {
            time: interviewTime.format(new Date(event.data.scheduledAt)),
          })
        : t('history.events.interviewScheduledBare');
    case 'interview.completed':
      return t(
        event.data
          ? 'history.events.interviewCompleted'
          : 'history.events.interviewCompletedBare',
      );
    case 'interview.updated':
      return t(
        event.data?.timeChanged
          ? 'history.events.interviewUpdated'
          : 'history.events.interviewDetailsUpdated',
      );
    case 'interview.reschedule_answered':
      return t(
        event.data?.outcome === 'COUNTERED'
          ? 'history.events.rescheduleCountered'
          : 'history.events.rescheduleClosed',
      );
    case 'interview.result_recorded': {
      if (!event.data) return t('history.events.interviewCompletedBare');
      const { result, onBehalf } = event.data;
      const outcome = result === 'PASS' ? 'Passed' : 'Failed';
      return t(
        `history.events.interview${outcome}${onBehalf ? 'OnBehalf' : ''}`,
      );
    }
    case 'interview.reschedule_requested':
      return t('history.events.rescheduleRequested');
    case 'interview.reschedule_escalated':
      return t('history.events.rescheduleEscalated');
    case 'interview.no_show':
      if (!event.data) return t('history.events.unknown');
      return t(
        event.data.who === 'CANDIDATE'
          ? 'history.events.noShowCandidate'
          : 'history.events.noShowLead',
      );
    case 'application.tl_accepted':
      return t(
        event.data?.onBehalf
          ? 'history.events.tlAcceptedOnBehalf'
          : 'history.events.tlAccepted',
      );
    case 'application.team_lead_changed':
      return event.data
        ? t('history.events.teamLeadChanged', {
            from: event.data.from ?? t('history.events.userUnavailable'),
            to: event.data.to ?? t('history.events.userUnavailable'),
          })
        : t('history.events.teamLeadChangedBare');
    case 'application.vacancy_changed': {
      const { key, values } = vacancyMovedMessage(event.data);
      return t(key, values);
    }
    case 'application.handed_over':
      return t('history.events.handedOver');
    case 'application.handover_revoked':
      return t('history.events.handoverRevoked');
    case 'application.reactivated':
      return t('history.events.reactivated');
    case 'candidate.updated': {
      if (!event.data?.fields.length) return t('history.events.updatedBare');
      const fields = event.data.fields.map((code) => {
        const known = HISTORY_FIELDS.find((field) => field === code);
        return known
          ? t(`history.fields.${known}`)
          : t('history.fields.unknown');
      });
      return t('history.events.updated', {
        fields: [...new Set(fields)].join(', '),
      });
    }
    case 'candidate.flag_set':
      return t(
        event.data ? 'history.events.flagSet' : 'history.events.flagSetBare',
      );
    case 'candidate.flag_cleared':
      return t(
        event.data
          ? 'history.events.flagCleared'
          : 'history.events.flagClearedBare',
      );
    case 'candidate.file_uploaded':
      return t(
        event.data?.kind === 'CV'
          ? 'history.events.cvUploaded'
          : 'history.events.fileUploaded',
      );
    case 'candidate.file_removed': {
      const kind =
        event.data?.kind === 'ATTACHMENT' ? 'OTHER' : event.data?.kind;
      return kind === 'CV' || kind === 'OTHER'
        ? t('history.events.fileRemovedKind', {
            kind: t(`history.fileKinds.${kind}`),
          })
        : t('history.events.fileRemoved');
    }
    case 'candidate.created':
      return t('history.events.created');
    case 'candidate.merged':
      return t('history.events.merged');
    case 'candidate.vertical_transferred':
      return t('history.events.verticalTransferred');
    case 'candidate.deleted':
      return t('history.events.deleted');
    case 'candidate.photo_set':
      return t('history.events.photoSet');
    case 'candidate.photo_removed':
      return t('history.events.photoRemoved');
    case 'application.owner_reassigned':
      return t('history.events.ownerReassigned');
    case 'comment.added':
      return t('history.events.commentAdded');
    default: {
      const unreachable: never = event;
      return unknownHistoryEvent(unreachable, t);
    }
  }
}

export function historyEventDetails(
  event: CandidateHistoryEvent,
  t: Translate,
): string[] {
  switch (event.type) {
    case 'probation.started':
    case 'probation.passed':
    case 'probation.failed':
    case 'probation.corrected':
    case 'probation.reopened':
      return [
        ...probationDates(event.data, t),
        ...(event.reason
          ? [t('history.probation.reason', { reason: event.reason })]
          : []),
        ...commentLines(event.comment, t),
      ];
    case 'application.stage_changed':
    case 'application.force_moved':
      return commentLines(event.comment, t);
    default:
      return [];
  }
}

function commentLines(comment: string | undefined, t: Translate): string[] {
  return comment ? [t('history.probation.comment', { comment })] : [];
}

function unknownHistoryEvent(_event: never, t: Translate): string {
  return t('history.events.unknown');
}
