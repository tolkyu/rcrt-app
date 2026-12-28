import type { PermissionCode } from '@/server/authz/permissions';
import { fixedClock } from '@/server/domain/clock';
import type {
  OfferCaseFacts,
  OfferFacts,
  OfferStatus,
  OfferTerms,
} from '@/server/domain/offer/model';
import { validity } from '@/server/domain/offer/validity';

export const NOW = new Date('2027-02-10T09:00:00Z');
export const TODAY = '2027-02-10';
export const clock = fixedClock(NOW);

export const terms = (overrides: Partial<OfferTerms> = {}): OfferTerms => ({
  amountMinor: 200_000n,
  currency: 'USD',
  grossNet: 'NET',
  period: 'MONTH',
  startDate: '2027-03-01',
  probationDays: 60,
  additionalTerms: null,
  ...overrides,
});

export const term = (letterDate: string) => ({
  letterDate,
  ...validity(letterDate, 5),
});

export const offer = (
  status: OfferStatus,
  overrides: Partial<OfferFacts> = {},
): OfferFacts => ({
  id: 'offer-1',
  versionNo: 1,
  status,
  terms: terms(),
  term: status === 'DRAFT' ? null : term('2027-02-08'),
  sentAt: status === 'DRAFT' ? null : new Date('2027-02-08T10:00:00Z'),
  ...overrides,
});

export const formed = () => offer('DRAFT', { term: term(TODAY) });
export const lapsed = () => offer('SENT', { term: term('2027-02-01') });

export const facts = (
  overrides: Partial<OfferCaseFacts> = {},
): OfferCaseFacts => ({
  stage: 'OFFER',
  vacancyStatus: 'OPEN',
  vacancyDeleted: false,
  verticalHasHeadHr: true,
  ...overrides,
});

export const ALL_GRANTS: ReadonlySet<PermissionCode> = new Set<PermissionCode>([
  'offer.draft',
  'offer.send',
  'offer.outcome.record',
]);
