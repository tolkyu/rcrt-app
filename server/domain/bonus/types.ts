import type {
  BONUS_CHANGE_MODES,
  BONUS_PART_KINDS,
  BONUS_PART_STATES,
  BONUS_SCHEMES,
} from '../../../lib/bonus-options';
import type { VacancyStatus } from '../../authz/types';
import type { KyivDate } from '../pipeline/working-days';

export type BonusScheme = (typeof BONUS_SCHEMES)[number];
export type PartKind = (typeof BONUS_PART_KINDS)[number];
export type PartState = (typeof BONUS_PART_STATES)[number];
export type BonusChangeMode = (typeof BONUS_CHANGE_MODES)[number];

export interface BonusTerms {
  readonly amountMinor: bigint;
  readonly scheme: BonusScheme;
}

export interface BonusShare {
  readonly kind: PartKind;
  readonly amountMinor: bigint;
}

export interface BonusSnapshot {
  readonly override: boolean;
  readonly amountMinor: bigint | null;
  readonly scheme: BonusScheme | null;
}

export type ChangeFacts =
  | {
      readonly target: 'POSITION';
      readonly current: BonusSnapshot;
      readonly pendingRequest: boolean;
    }
  | {
      readonly target: 'VACANCY';
      readonly current: BonusSnapshot;
      readonly pendingRequest: boolean;
      readonly status: VacancyStatus;
      readonly deleted: boolean;
      readonly positionScheme: BonusScheme | null;
      readonly lastApprovedAt: Date | null;
    };

export interface ProposedChange {
  readonly intent: 'DIRECT' | 'REQUEST' | 'APPROVE';
  readonly mode: BonusChangeMode;
  readonly scheme: BonusScheme | null;
  readonly expected: BonusSnapshot;
}

export type ChangeRefusal =
  | {
      readonly code:
        | 'VACANCY_NOT_OPEN'
        | 'BONUS_REQUEST_PENDING'
        | 'BONUS_REQUEST_STALE'
        | 'STALE_STATE'
        | 'POSITION_SCHEME_MISSING'
        | 'SCHEME_REQUIRED';
    }
  | {
      readonly code: 'BONUS_CHANGE_TOO_SOON';
      readonly nextChangeOn: KyivDate;
    };
