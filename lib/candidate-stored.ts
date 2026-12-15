import type { CandidateFormValues, StoredCandidate } from './candidate-form';
import { formatSalaryAmount } from './vacancy-salary';

export function storedFormValues(
  stored: StoredCandidate,
  defaultCurrency: string,
): CandidateFormValues {
  return {
    verticalId: stored.verticalId,
    sourcerId: '',
    fullName: stored.fullName,
    sourceChannel: stored.sourceChannel ?? '',
    tags: stored.tags.join(', '),
    email: stored.email ?? '',
    phone: stored.phone ?? '',
    telegram: stored.telegram ?? '',
    linkedinUrl: stored.linkedinUrl ?? '',
    portfolio: stored.portfolioUrls.join('\n'),
    location: stored.location ?? '',
    currentCompany: stored.currentCompany ?? '',
    currentTitle: stored.currentTitle ?? '',
    salaryAmount: stored.expectedSalary
      ? formatSalaryAmount(stored.expectedSalary.amountMinor)
      : '',
    salaryCurrency: stored.expectedSalary?.currency ?? defaultCurrency,
    consent: stored.consentGivenOn !== null,
    consentGivenOn: stored.consentGivenOn ?? '',
  };
}
