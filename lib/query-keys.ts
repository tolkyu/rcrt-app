import type { BoardFilters } from './application-board';
import type { CandidateListFilters } from './candidate-filters';
import type { HistoryFilter } from './candidate-history';
import type { RejectionReasonQuery } from './schemas/application';
import type { VacancyApplicationState } from './schemas/vacancy-application';

export const routingGroupQueries = {
  predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey[0] === 'vacancy' && queryKey[2] === 'routing-group',
};

export const cloneSuggestionQueries = {
  predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey[0] === 'vacancy' && queryKey[2] === 'clone-suggestions',
};

export const queryKeys = {
  statistics: (
    block: string,
    filters: Readonly<Record<string, string | undefined>>,
  ) => ['statistics', block, filters] as const,
  me: () => ['me'] as const,
  dashboardKpi: () => ['dashboard', 'kpi'] as const,
  ownInvites: () => ['invitations'] as const,
  mySessions: () => ['me', 'sessions'] as const,
  myMfa: () => ['me', 'mfa'] as const,
  myLoginHistory: () => ['me', 'login-history'] as const,
  cancellationTextsAll: () => ['cancellation-text'] as const,
  cancellationText: (applicationId: string) =>
    ['cancellation-text', applicationId.toLowerCase()] as const,
  verticals: () => ['verticals'] as const,
  rejectionReasons: (audience?: RejectionReasonQuery['audience']) =>
    audience
      ? (['rejection-reasons', audience] as const)
      : (['rejection-reasons'] as const),
  bonusParts: (filters: Readonly<Record<string, string | undefined>>) =>
    ['bonus', 'parts', filters] as const,
  bonusPartOptions: () => ['bonus', 'part-options'] as const,
  bonusAll: () => ['bonus'] as const,
  bonusPositions: () => ['bonus', 'positions'] as const,
  bonusLaunch: () => ['bonus', 'launch'] as const,
  bonusRequestsAll: () => ['bonus', 'requests'] as const,
  bonusRequests: (mode: 'decide' | 'request') =>
    ['bonus', 'requests', mode] as const,
  vacancyBonusAll: (id: string) =>
    ['bonus', 'vacancy', id.toLowerCase()] as const,
  vacancyBonus: (id: string, positionId: string | null) =>
    ['bonus', 'vacancy', id.toLowerCase(), positionId] as const,
  positionsAll: () => ['positions'] as const,
  positions: (filters: Readonly<{ status: string; verticalId?: string }>) =>
    ['positions', filters] as const,
  vacanciesAll: () => ['vacancies'] as const,
  vacancies: (filters: Readonly<Record<string, unknown>>) =>
    ['vacancies', filters] as const,
  vacancyPicker: (
    verticalId: string,
    qHash: string,
  ): readonly [string, string, string, string] => [
    'vacancies',
    'picker',
    verticalId.toLowerCase(),
    qHash,
  ],
  vacancyDraftCount: () => ['vacancies', 'draft-count'] as const,
  vacancyAll: () => ['vacancy'] as const,
  vacancy: (id: string) => ['vacancy', id.toLowerCase()] as const,
  vacancyContent: (id: string) =>
    ['vacancy', id.toLowerCase(), 'content'] as const,
  vacancyRoutingGroup: (id: string) =>
    ['vacancy', id.toLowerCase(), 'routing-group'] as const,
  vacancyDeletePreview: (id: string) =>
    ['vacancy-delete-preview', id.toLowerCase()] as const,
  vacancyAssignableRecruiters: (id: string) =>
    ['vacancy', id.toLowerCase(), 'assignable-recruiters'] as const,
  vacancyApplicationsAll: (id: string): readonly [string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'applications',
  ],
  vacancyStageCounts: (
    id: string,
  ): readonly [string, string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'applications',
    'counts',
  ],
  vacancyApplications: (
    id: string,
    state: VacancyApplicationState,
  ): readonly [string, string, string, VacancyApplicationState] => [
    'vacancy',
    id.toLowerCase(),
    'applications',
    state,
  ],
  vacancyPool: (
    id: string,
    qHash: string,
  ): readonly [string, string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'pool',
    qHash,
  ],
  vacancyPoolAll: (id: string): readonly [string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'pool',
  ],
  cloneSuggestions: (id: string): readonly [string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'clone-suggestions',
  ],
  vacancyHistory: (id: string): readonly [string, string, string] => [
    'vacancy',
    id.toLowerCase(),
    'history',
  ],
  comments: (applicationId: string) =>
    ['comments', applicationId.toLowerCase()] as const,
  mentionableAll: (applicationId: string) =>
    ['mentionable', applicationId.toLowerCase()] as const,
  mentionable: (applicationId: string, query: string) =>
    ['mentionable', applicationId.toLowerCase(), query] as const,
  candidatesAll: () => ['candidates'] as const,
  candidates: (filters: CandidateListFilters) =>
    ['candidates', 'list', filters] as const,
  candidateSearch: (filters: CandidateListFilters, qHash: string) =>
    ['candidates', 'search', { filters, qHash }] as const,
  candidateFilterOptions: () => ['candidates', 'filterOptions'] as const,
  globalSearchAll: () => ['global-search'] as const,
  applicationsAll: () => ['applications'] as const,
  applicationAll: () => ['application'] as const,
  application: (id: string) => ['application', id.toLowerCase()] as const,
  routingOptions: (applicationId: string) =>
    ['application', applicationId.toLowerCase(), 'routing-options'] as const,
  applicationBoards: () => ['applications', 'board'] as const,
  applicationBoard: (filters: BoardFilters) =>
    ['applications', 'board', filters] as const,
  tasksMe: () => ['tasks', 'me'] as const,
  polygraphQueue: () => ['tasks', 'me', 'polygraph-queue'] as const,
  calendarAll: () => ['calendar'] as const,
  calendar: (from: string, to: string) => ['calendar', from, to] as const,
  timelineApplication: (id: string) =>
    ['timeline', 'application', id.toLowerCase()] as const,
  globalSearch: (qHash: string) => ['global-search', qHash] as const,
  candidateAll: () => ['candidate'] as const,
  routingPreview: (
    candidateId: string,
    positionId: string,
    sourceApplicationId?: string,
  ) =>
    [
      'routing-preview',
      candidateId.toLowerCase(),
      positionId,
      sourceApplicationId?.toLowerCase() ?? null,
    ] as const,
  candidateBonus: (
    candidateId: string,
    applicationId: string,
    version: number,
  ) =>
    [
      'candidate',
      candidateId.toLowerCase(),
      'bonus',
      applicationId.toLowerCase(),
      version,
    ] as const,
  candidate: (id: string) => ['candidate', id.toLowerCase()] as const,
  candidatePolygraph: (candidateId: string, applicationId: string) =>
    [
      'candidate',
      candidateId.toLowerCase(),
      'polygraph',
      applicationId.toLowerCase(),
    ] as const,
  candidateOffer: (candidateId: string, applicationId: string) =>
    [
      'candidate',
      candidateId.toLowerCase(),
      'offer',
      applicationId.toLowerCase(),
    ] as const,
  candidateProbation: (candidateId: string, applicationId: string) =>
    [
      'candidate',
      candidateId.toLowerCase(),
      'probation',
      applicationId.toLowerCase(),
    ] as const,
  offerDraft: (candidateId: string, applicationId: string, mode: string) =>
    [
      'candidate',
      candidateId.toLowerCase(),
      'offer-draft',
      applicationId.toLowerCase(),
      mode,
    ] as const,
  interviewDraft: (applicationId: string, kind: string) =>
    ['interview-draft', applicationId, kind] as const,
  candidateHistory: (id: string, filter: HistoryFilter) =>
    ['candidate', id.toLowerCase(), 'history', filter] as const,
  candidateHistoryAll: (id: string) =>
    ['candidate', id.toLowerCase(), 'history'] as const,
  privateNotes: (candidateId: string) =>
    ['candidate', candidateId.toLowerCase(), 'private-notes'] as const,
  applicationOwners: (candidateId: string) =>
    ['candidate', candidateId.toLowerCase(), 'application-owners'] as const,
  candidateFiles: (id: string) =>
    ['candidate', id.toLowerCase(), 'files'] as const,
  candidateTransferOptions: (id: string) =>
    ['candidate', id.toLowerCase(), 'transfer-options'] as const,
  candidatePhoto: (id: string, fileId: string) =>
    ['candidatePhoto', id.toLowerCase(), fileId] as const,
  polygraphLocations: () => ['polygraph-locations'] as const,
  settingsOfferTemplate: () => ['settings', 'offer-template'] as const,
  settingsPolygraphLocations: () =>
    ['settings', 'polygraph-locations'] as const,
  settingsVerticals: () => ['settings', 'verticals'] as const,
  settingsAudit: (filters: Readonly<Record<string, string | undefined>>) =>
    ['settings', 'audit', filters] as const,
  settingsUsers: (
    filters: Readonly<Record<string, string | string[] | undefined>>,
  ) => ['settings', 'users', filters] as const,
  settingsAuditActors: (q: string) => ['settings', 'audit-actors', q] as const,
  settingsAuditRecord: (id: string) =>
    ['settings', 'audit-record', id] as const,
  settingsUser: (id: string) => ['settings', 'user', id] as const,
  settingsUserEvents: (id: string) =>
    ['settings', 'user', id, 'events'] as const,
};

export const LOGIN_HISTORY_PAGE = 10;
