import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  submitCandidate,
  type CandidateCreateRun,
} from '@/components/candidates/form/candidate-create-run';
import {
  submitCandidateEdit,
  type CandidateEditRun,
} from '@/components/candidates/form/candidate-edit-run';
import { isSameActor } from '@/lib/candidate-form-send';
import { toast } from '@/lib/toast';

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const run = ({
  mounted,
  sameActor = true,
}: {
  mounted: boolean;
  sameActor?: boolean;
}) => {
  const lib = {
    parseCandidateForm: () => ({ ok: true, body: {} }),
    createAttemptKeys: () => ({ keyFor: () => 'key', reset: vi.fn() }),
    createCandidate: vi
      .fn()
      .mockResolvedValue({ id: OTHER, fullName: 'Олена Тимошенко' }),
    isSameActor: vi.fn().mockResolvedValue(sameActor),
    lookupPossibleDuplicates: vi
      .fn()
      .mockResolvedValue({ items: [], exact: null }),
  };
  const handle = {
    form: { getValues: () => ({}) },
    summaryRef: { current: null },
    sourcer: false,
    clearSummaryList: vi.fn(),
    showErrors: vi.fn(),
    lock: { mountedRef: { current: mounted } },
  };
  return {
    lib,
    actorId: ACTOR,
    handle,
    attempts: { current: null },
    t: (key: string) => key,
    setDuplicate: vi.fn(),
    setMatches: vi.fn(),
    setCreated: vi.fn(),
    setPending: vi.fn(),
    unlock: vi.fn(),
  };
};

const submit = (input: ReturnType<typeof run>) =>
  submitCandidate(input as unknown as CandidateCreateRun, true);

const MATCH = {
  id: ACTOR,
  fullName: 'Олена Шевчук',
  currentTitle: null,
  currentCompany: null,
  matchedOn: ['PHONE'],
};

describe('the lookup before a create [STORY-CAND-02-2, CAND-02-1]', () => {
  const unconfirmed = (input: ReturnType<typeof run>) =>
    submitCandidate(input as unknown as CandidateCreateRun, false);

  it('shows the exact duplicate and neither the panel nor a create', async () => {
    const input = run({ mounted: true });
    input.lib.lookupPossibleDuplicates.mockResolvedValue({
      items: [],
      exact: { match: 'VISIBLE', candidateId: OTHER },
    });
    await unconfirmed(input);
    expect(input.unlock).toHaveBeenCalledTimes(1);
    expect(input.setDuplicate).toHaveBeenLastCalledWith(expect.any(Function));
    const update = input.setDuplicate.mock.calls.at(-1)?.[0] as (
      current: { attempt: number } | null,
    ) => unknown;
    expect(update(null)).toEqual({ candidateId: OTHER, attempt: 1 });
    expect(update({ attempt: 2 })).toEqual({ candidateId: OTHER, attempt: 3 });
    expect(input.setMatches).toHaveBeenCalledTimes(1);
    expect(input.setMatches).toHaveBeenCalledWith([]);
    expect(input.lib.createCandidate).not.toHaveBeenCalled();
  });

  it('hides the holder of a hidden exact duplicate', async () => {
    const input = run({ mounted: true });
    input.lib.lookupPossibleDuplicates.mockResolvedValue({
      items: [],
      exact: { match: 'HIDDEN' },
    });
    await unconfirmed(input);
    const update = input.setDuplicate.mock.calls.at(-1)?.[0] as (
      current: null,
    ) => unknown;
    expect(update(null)).toEqual({ candidateId: null, attempt: 1 });
    expect(input.lib.createCandidate).not.toHaveBeenCalled();
  });

  it('shows the panel for partial matches and creates nothing yet', async () => {
    const input = run({ mounted: true });
    input.lib.lookupPossibleDuplicates.mockResolvedValue({
      items: [MATCH],
      exact: null,
    });
    await unconfirmed(input);
    expect(input.setMatches).toHaveBeenLastCalledWith([MATCH]);
    expect(input.unlock).toHaveBeenCalledTimes(1);
    expect(input.lib.createCandidate).not.toHaveBeenCalled();
  });

  it('creates when nothing matches or the lookup fails', async () => {
    const none = run({ mounted: true });
    await unconfirmed(none);
    expect(none.lib.createCandidate).toHaveBeenCalledTimes(1);
    const failed = run({ mounted: true });
    failed.lib.lookupPossibleDuplicates.mockRejectedValue(new Error('x'));
    await unconfirmed(failed);
    expect(failed.lib.createCandidate).toHaveBeenCalledTimes(1);
  });

  it('does nothing once the form is gone', async () => {
    const input = run({ mounted: false });
    input.lib.lookupPossibleDuplicates.mockResolvedValue({
      items: [],
      exact: { match: 'HIDDEN' },
    });
    await unconfirmed(input);
    expect(input.unlock).not.toHaveBeenCalled();
    expect(input.lib.createCandidate).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('a create that answers after the form is gone [STORY-CAND-01-1]', () => {
  it('shows the created step and no toast while the form is mounted', async () => {
    const input = run({ mounted: true });
    await submit(input);
    expect(input.setCreated).toHaveBeenCalledWith({
      id: OTHER,
      fullName: 'Олена Тимошенко',
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(input.lib.isSameActor).not.toHaveBeenCalled();
  });

  it('confirms by toast to the same actor after the form unmounted', async () => {
    const input = run({ mounted: false });
    await submit(input);
    expect(input.lib.isSameActor).toHaveBeenCalledWith(ACTOR);
    expect(toast.success).toHaveBeenCalledWith('create.created', {
      description: 'Олена Тимошенко',
    });
    expect(input.setCreated).not.toHaveBeenCalled();
  });

  it('stays silent after a session loss or an actor change', async () => {
    await submit(run({ mounted: false, sameActor: false }));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('an edit that answers after the form is gone [STORY-CAND-01-2]', () => {
  const edit = async (mounted: boolean, sameActor: boolean) => {
    const base = run({ mounted, sameActor });
    const input = {
      ...base,
      lib: {
        ...base.lib,
        parseCandidateEdit: () => ({ ok: true, body: {} }),
        updateCandidate: vi.fn().mockResolvedValue(undefined),
      },
      id: OTHER,
      baseline: {},
      saved: vi.fn(),
    };
    await submitCandidateEdit(input as unknown as CandidateEditRun);
    return input;
  };

  it('finishes on the card while the form is mounted', async () => {
    const input = await edit(true, true);
    expect(input.saved).toHaveBeenCalledOnce();
    expect(input.lib.isSameActor).not.toHaveBeenCalled();
  });

  it('confirms by toast to the same actor only', async () => {
    const input = await edit(false, true);
    expect(input.saved).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('edit.saved');
    vi.mocked(toast.success).mockClear();
    await edit(false, false);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('isSameActor', () => {
  const me = (id: string) =>
    Response.json({
      user: {
        id,
        email: 'a@example.com',
        fullName: 'А Б',
        timezone: 'Europe/Kyiv',
      },
      roles: [],
      mfaRequired: false,
      grants: [],
    });

  it.each([
    ['the same user', () => me(ACTOR), true],
    ['another user', () => me(OTHER), false],
    [
      'an ended session',
      () => Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }),
      false,
    ],
  ])('answers for %s', async (_name, answer, expected) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer()));
    await expect(isSameActor(ACTOR)).resolves.toBe(expected);
  });
});
