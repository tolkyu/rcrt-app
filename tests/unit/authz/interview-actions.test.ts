import { describe, expect, it } from 'vitest';
import { can } from '@/server/authz/can';
import type { Stage } from '@/server/authz/types';
import {
  application,
  ECOMMERCE,
  ME,
  OTHER,
  ROLE_COLUMNS,
  roleContext,
} from './fixtures';
import { ACTION_ROWS, outcomeOf } from './interview-actions';

const reached = (stage: Stage): Stage =>
  stage === 'REJECTED' ? 'TL_INTERVIEW' : stage;

const at = (stage: Stage, overrides = {}) =>
  application({
    stage,
    maxStageReached: reached(stage),
    ownerId: ME,
    teamLeadId: ME,
    ...overrides,
  });

describe.each(ACTION_ROWS)(
  '$name at $stage [VIS-01, VIS-02, PIPE-08, RESCH-01]',
  ({ permission, stage, outcomes }) => {
    const outcome = (
      role: (typeof ROLE_COLUMNS)[number],
      resource = at(stage),
    ) => {
      const ctx = roleContext(role);
      return outcomeOf(
        ctx,
        permission,
        can(ctx, 'application.read', resource),
        () => can(ctx, permission, resource),
      );
    };

    it.each(ROLE_COLUMNS)('%s', (role) => {
      const expected = outcomes[role];
      const hidden =
        expected === 'ok' &&
        (role === 'HEAD_HR' || role === 'HR') &&
        stage !== 'POLYGRAPH';
      expect(outcome(role)).toBe(hidden ? '404' : expected);
    });

    it.each(ROLE_COLUMNS.filter((role) => role !== 'ADMIN'))(
      '%s gets nothing in another vertical',
      (role) => {
        expect(outcome(role, at(stage, { verticalId: ECOMMERCE }))).not.toBe(
          'ok',
        );
        if (outcomes[role] === 'ok')
          expect(outcome(role, at(stage, { verticalId: ECOMMERCE }))).toBe(
            '404',
          );
      },
    );

    it('refuses the sourcer who is not the owner and hides a foreign Team Lead', () => {
      const sourced = at(stage, {
        ownerId: OTHER,
        sourcerId: ME,
        teamLeadId: OTHER,
      });
      expect(outcome('RECRUITER', sourced)).toBe('403');
      expect(outcome('TEAM_LEAD', sourced)).toBe(
        outcomes.TEAM_LEAD === 'ok' ? '404' : outcomes.TEAM_LEAD,
      );
    });
  },
);
