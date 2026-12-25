import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateCardRoute } from '@/components/candidates/candidate-card-route';

const seen = vi.hoisted(() => ({
  search: '',
  openComments: undefined as boolean | undefined,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(seen.search),
}));
vi.mock('@/components/candidates/candidate-card-frame', () => ({
  CandidateCardFrame: (props: { children: unknown }) => props.children,
}));
vi.mock('@/components/candidates/candidate-card-view', () => ({
  CandidateCardView: (props: { openComments: boolean }) => {
    seen.openComments = props.openComments;
    return null;
  },
}));

afterEach(cleanup);

describe('comments deep link parameter [CAND-04, D233]', () => {
  it.each([
    ['tab=comments', true],
    ['app=1&tab=comments', true],
    ['', false],
    ['tab=history', false],
    ['tab=COMMENTS', false],
    ['tab=comments&tab=comments', false],
    ['tab=comments&tab=info', false],
  ])('reads %j as %s', (search, expected) => {
    seen.search = search;
    render(createElement(CandidateCardRoute, { candidateId: 'x', grants: [] }));
    expect(seen.openComments).toBe(expected);
  });
});
