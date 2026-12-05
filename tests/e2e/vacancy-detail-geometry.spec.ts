import { randomUUID } from 'node:crypto';
import {
  expect,
  test as base,
  type Locator,
  type Page,
} from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile, type E2EUser } from '../support/e2e-session';
import { VACANCY_LOCATION_MAX } from '../../lib/vacancy-options';
import { VACANCY_TITLE_MAX } from '../../lib/vacancy-limits';
import { richTextDocSchema } from '../../lib/schemas/rich-text';
import { openHydrated } from '../support/hydration';
import { withOwner } from '../support/vacancy-request-db';
import { addTeamFixture } from '../support/vacancy-team-db';
import { textDoc } from './support/vacancy-content';

const t = messages.vacancies;
const TOKEN = 'НаддовгийТокен'.repeat(18).slice(0, VACANCY_LOCATION_MAX);
const DESCRIPTION = `Обов’язки медіабаєра 🚀 ${TOKEN}`;
const test = base.extend<{
  vacancy: Awaited<ReturnType<typeof addTeamFixture>>;
}>({
  vacancy: async ({ page }, run) => {
    const vacancy = await addTeamFixture({
      title:
        `M8-${randomUUID()} ${'Українська назва вакансії '.repeat(8)}`.slice(
          0,
          VACANCY_TITLE_MAX,
        ),
      status: 'OPEN',
      teamLead: 'vasyl.tl@demo',
      recruiters: ['recruiter1.gambling@demo'],
      urgent: true,
    });
    try {
      await withOwner(
        (sql) => sql`
        update app.vacancy set salary_min_minor = 123456789,
          salary_max_minor = 987654321, salary_currency = 'USD',
          location = ${TOKEN}, description_doc = ${sql.json(richTextDocSchema.parse(textDoc(DESCRIPTION)))},
          requirements_doc = ${sql.json(richTextDocSchema.parse(textDoc('Вимоги до кандидата: досвід та уважність.')))}
        where id = ${vacancy.id} and title = ${vacancy.title}`,
      );
      await run(vacancy);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await withOwner(
        (sql) => sql`
        update app.vacancy set deleted_at = now(), deleted_by = created_by,
          delete_reason = 'M8 geometry cleanup'
        where id = ${vacancy.id} and title = ${vacancy.title} and deleted_at is null`,
      );
    }
  },
});

async function rectangle(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected a rendered section rectangle');
  return box;
}

async function noHorizontalOverflow(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
}

const section = (scope: Page | Locator, name: string) =>
  scope.getByRole('region', { name, exact: true });
const field = (scope: Locator, label: string) =>
  scope.locator('dt').filter({ hasText: label }).locator('+ dd');

async function exactTerms(terms: Locator) {
  await expect(terms.locator('dt')).toHaveCount(12);
  expect(await field(terms, t.fields.salary).textContent()).toBe(
    '1\u00a0234\u00a0567,89\u00a0USD – 9\u00a0876\u00a0543,21\u00a0USD',
  );
  expect(await field(terms, t.fields.openedAt).textContent()).toBe(
    '02.11.2026',
  );
  expect(await field(terms, t.fields.createdAt).textContent()).toBe(
    '02.11.2026',
  );
}

const USERS = [
  'head.recruiter.gambling@demo',
  'vasyl.tl@demo',
  'hr@demo',
] satisfies E2EUser[];
for (const user of USERS) {
  test.describe(`detail geometry ${user} [M8-A, VAC-04]`, () => {
    test.use({ storageState: sessionFile(user), reducedMotion: 'reduce' });
    test.skip(
      ({ isMobile }) => isMobile,
      'Explicit viewport matrix runs once on desktop.',
    );

    test('uses available width and 1:1.6 desktop sections with readable content', async ({
      page,
      vacancy,
    }) => {
      for (const width of [1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await openHydrated(page, `/vacancies/${vacancy.id}`);
        await expect(
          page.getByRole('heading', { level: 1, name: vacancy.title }),
        ).toBeVisible();
        const team = section(page, t.teamTitle);
        const terms = section(page, t.termsTitle);
        const content = section(page, t.contentCard.title);
        await expect(content).toContainText(DESCRIPTION);
        const card = team.locator('xpath=ancestor::*[@data-slot="card"][1]');
        const [mainBox, cardBox, teamBox, termsBox, contentBox] =
          await Promise.all([
            rectangle(page.getByRole('main')),
            rectangle(card),
            rectangle(team),
            rectangle(terms),
            rectangle(content),
          ]);
        const padding = await page.getByRole('main').evaluate((element) => {
          const style = getComputedStyle(element);
          return (
            Number.parseFloat(style.paddingLeft) +
            Number.parseFloat(style.paddingRight)
          );
        });
        expect(
          Math.abs(cardBox.width - (mainBox.width - padding)),
        ).toBeLessThanOrEqual(2);
        expect(termsBox.x - (teamBox.x + teamBox.width)).toBeCloseTo(24, 0);
        expect(termsBox.width / teamBox.width).toBeCloseTo(1.6, 1);
        expect(contentBox.y).toBeGreaterThanOrEqual(
          Math.max(teamBox.y + teamBox.height, termsBox.y + termsBox.height),
        );
        expect(contentBox.width).toBeGreaterThan(termsBox.width);
        const prose = await rectangle(
          content.getByText(DESCRIPTION, { exact: true }),
        );
        expect(prose.width).toBeLessThanOrEqual(720);
        await exactTerms(terms);
        await noHorizontalOverflow(page);
      }
    });

    test('stacks sections at 320/390/768/1024 without losing long text or exact terms', async ({
      page,
      vacancy,
    }) => {
      for (const width of [320, 390, 768, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        await openHydrated(page, `/vacancies/${vacancy.id}`);
        const team = section(page, t.teamTitle);
        const terms = section(page, t.termsTitle);
        const content = section(page, t.contentCard.title);
        await expect(content).toContainText(DESCRIPTION);
        const [teamBox, termsBox, contentBox] = await Promise.all([
          rectangle(team),
          rectangle(terms),
          rectangle(content),
        ]);
        if (user === 'head.recruiter.gambling@demo') {
          const urgency = await rectangle(section(page, t.urgency.title));
          expect(teamBox.y).toBeGreaterThanOrEqual(urgency.y + urgency.height);
        }
        expect(termsBox.y).toBeGreaterThanOrEqual(teamBox.y + teamBox.height);
        expect(contentBox.y).toBeGreaterThanOrEqual(
          termsBox.y + termsBox.height,
        );
        expect(Math.abs(teamBox.x - termsBox.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(teamBox.width - termsBox.width)).toBeLessThanOrEqual(1);
        await exactTerms(terms);
        await noHorizontalOverflow(page);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          vacancy.title,
        );
      }
    });

    test('keeps the 1440/1920 inspector in one column', async ({
      page,
      vacancy,
    }) => {
      for (const width of [1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await openHydrated(page, `/vacancies?vacancy=${vacancy.id}`);
        const preview = page.getByRole('complementary', {
          name: t.previewLabel,
        });
        await expect(
          preview.getByRole('heading', { name: vacancy.title }),
        ).toBeVisible();
        const team = await rectangle(section(preview, t.teamTitle));
        const terms = await rectangle(section(preview, t.termsTitle));
        expect(terms.y).toBeGreaterThanOrEqual(team.y + team.height);
        expect(Math.abs(team.x - terms.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(team.width - terms.width)).toBeLessThanOrEqual(1);
        await exactTerms(section(preview, t.termsTitle));
      }
    });
  });
}
