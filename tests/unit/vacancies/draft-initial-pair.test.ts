import { beforeEach, describe, expect, it, vi } from 'vitest';
import EditVacancyPage from '@/app/(app)/vacancies/[vacancyId]/edit/page';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  content: vi.fn(),
  reload: vi.fn(),
  author: true,
  probation: false,
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.author = true;
  mocks.probation = false;
});
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: async () => ({ auth: {} }),
}));
vi.mock('@/app/(app)/vacancies/_lib/vacancy', () => ({
  loadVacancy: mocks.detail,
  reloadVacancy: mocks.reload,
}));
vi.mock('@/app/(app)/vacancies/_lib/position-seed', () => ({
  loadPositionSeed: async () => undefined,
}));
vi.mock('@/server/services/vacancy-content', () => ({
  getVacancyContent: mocks.content,
}));
vi.mock('@/server/authz/can', () => ({ hasAnyGrant: () => false }));
vi.mock('@/server/authz/vacancy-author', () => ({
  vacancyAuthorKind: () => (mocks.author ? 'recruiter' : null),
  vacancyFormGrants: () => ({
    canSetTeamLead: false,
    canSetProbation: mocks.probation,
  }),
}));
vi.mock('@/components/vacancies/edit-not-draft', () => ({
  EditNotDraft: () => null,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/components/vacancies/vacancy-edit-form', () => ({
  VacancyEditForm: () => null,
}));
const VERTICAL = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const POSITION = '3f1e2d3c-4b5a-4968-8776-655443322110';
const VACANCY = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const draft = (changes: Partial<VacancyDetail> = {}): VacancyDetail => ({
  id: VACANCY,
  number: 'V-0015',
  title: 'Медіабаєр — Facebook',
  vertical: { id: VERTICAL, name: 'Гемблінг' },
  position: { id: POSITION, name: 'Медіабаєр — Facebook' },
  teamLead: null,
  recruiters: [],
  status: 'DRAFT',
  priority: 'NORMAL',
  source: 'APP',
  openedAt: null,
  createdAt: '2026-11-16T08:00:00.000Z',
  updatedAt: '2026-11-16T08:00:00.000Z',
  headcount: 2,
  seniority: 'Мідл',
  workFormat: null,
  employmentType: null,
  location: 'Київ',
  salaryMinMinor: '250000',
  salaryMaxMinor: '400050',
  salaryCurrency: 'USD',
  probationDays: 90,
  recruiterInitiated: true,
  version: 3,
  canChangeUrgency: false,
  canSelfAssign: false,
  canAssignRecruiters: false,
  canSetTeamLead: false,
  statusActions: [],
  canDelete: false,
  canProposeFromPool: false,
  canReadRoutingGroup: false,
  needsMfa: false,
  ...changes,
});

describe('D117 initial server revision pairing', () => {
  it.each([
    { probation: false, salaryMinMinor: null, salaryMaxMinor: null },
    { probation: true, salaryMinMinor: '0', salaryMaxMinor: '1001' },
  ])(
    'derives initial values from the paired server row and its grants %o',
    async (example) => {
      mocks.probation = example.probation;
      const stored = draft({
        salaryMinMinor: example.salaryMinMinor,
        salaryMaxMinor: example.salaryMaxMinor,
      });
      mocks.detail.mockResolvedValue(stored);
      mocks.content.mockResolvedValue({
        id: VACANCY,
        version: 3,
        status: 'DRAFT',
        descriptionDoc: null,
        requirementsDoc: null,
      });
      const page = await EditVacancyPage({
        params: Promise.resolve({ vacancyId: VACANCY }),
      });
      const formProps = page.props.children.props;
      expect(formProps.initialValues).toEqual(
        vacancyFormValues(stored, example.probation),
      );
      expect(formProps.vertical.canSetProbation).toBe(example.probation);
      expect(formProps.initialValues.probationDays).toBe(
        example.probation ? '90' : '',
      );
      expect(formProps.initialValues.salaryMin).toBe(
        example.salaryMinMinor === null ? '' : '0',
      );
      expect(formProps.initialValues.salaryMax).toBe(
        example.salaryMaxMinor === null ? '' : '10,01',
      );
    },
  );

  it('does not prepare form data or read content for an unauthorized author', async () => {
    mocks.author = false;
    mocks.detail.mockResolvedValue(draft());
    await expect(
      EditVacancyPage({ params: Promise.resolve({ vacancyId: VACANCY }) }),
    ).rejects.toThrow();
    expect(mocks.content).not.toHaveBeenCalled();
  });

  const content = (changes: object = {}) => ({
    id: VACANCY,
    version: 3,
    status: 'DRAFT',
    descriptionDoc: null,
    requirementsDoc: null,
    ...changes,
  });
  const open = () =>
    EditVacancyPage({ params: Promise.resolve({ vacancyId: VACANCY }) });

  it.each([{ version: 4 }, { id: VERTICAL }, { status: 'OPEN' }])(
    'never renders a mismatched content envelope %o: reads once more, then answers not found',
    async (mismatch) => {
      mocks.detail.mockResolvedValue(draft());
      mocks.reload.mockResolvedValue(draft());
      mocks.content.mockResolvedValue(content(mismatch));
      await expect(open()).rejects.toThrow('NEXT_NOT_FOUND');
      expect(mocks.reload).toHaveBeenCalledTimes(1);
      expect(mocks.content).toHaveBeenCalledTimes(2);
    },
  );
  it('adopts the newer pair when another tab saved between the two reads', async () => {
    mocks.detail.mockResolvedValue(draft());
    mocks.reload.mockResolvedValue(draft({ version: 4, title: 'Новий' }));
    mocks.content
      .mockResolvedValueOnce(content({ version: 4 }))
      .mockResolvedValueOnce(content({ version: 4 }));
    const page = await open();
    expect(page.props.children.props.vacancy.version).toBe(4);
    expect(page.props.children.props.initialValues.title).toBe('Новий');
  });
  it('shows the not-a-draft state when the second read finds the draft published', async () => {
    mocks.detail.mockResolvedValue(draft());
    mocks.reload.mockResolvedValue(draft({ status: 'OPEN', version: 4 }));
    mocks.content.mockResolvedValue(content({ version: 4 }));
    const page = await open();
    expect(page.props.vacancy.status).toBe('OPEN');
    expect(mocks.content).toHaveBeenCalledTimes(1);
  });
  it('opens the form only with matching identity, revision and DRAFT status', async () => {
    mocks.detail.mockResolvedValue(draft());
    mocks.content.mockResolvedValue({
      id: VACANCY,
      version: 3,
      status: 'DRAFT',
      descriptionDoc: null,
      requirementsDoc: null,
    });
    await expect(
      EditVacancyPage({ params: Promise.resolve({ vacancyId: VACANCY }) }),
    ).resolves.toBeTruthy();
  });
});
