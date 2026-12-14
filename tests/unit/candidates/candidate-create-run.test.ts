import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  submitCandidate,
  type CandidateCreateRun,
} from '@/components/candidates/form/candidate-create-run';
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
  };
};

const submit = (input: ReturnType<typeof run>) =>
  submitCandidate(input as unknown as CandidateCreateRun, true);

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
