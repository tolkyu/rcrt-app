import { execFile } from 'node:child_process';
import { appendFile, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const pages = [
  '/(app)/page',
  '/(app)/profile/page',
  '/(app)/settings/page',
  '/(app)/settings/users/page',
  '/(app)/settings/verticals/page',
  '/(app)/settings/priorities/page',
  '/(app)/settings/audit/page',
  '/(app)/settings/bonuses/page',
  '/(app)/vacancies/page',
  '/(app)/vacancies/new/page',
  '/(app)/vacancies/request/page',
  '/(app)/vacancies/positions/page',
  '/(app)/vacancies/[vacancyId]/(card)/page',
  '/(app)/vacancies/[vacancyId]/edit/page',
  '/(app)/vacancies/[vacancyId]/content/edit/page',
  '/(auth)/login/page',
  '/(auth)/invite/page',
  '/(auth)/mfa/setup/page',
  '/(auth)/mfa/verify/page',
  '/(auth)/session-expired/page',
  '/(auth)/auth/confirm/page',
] as const;
const routes = [
  '/profile',
  '/settings/users',
  '/settings/verticals',
  '/settings/priorities',
  '/settings/audit',
  'create',
  'draft',
] as const;
const devices = ['desktop', 'mobile-4g'] as const;
const metrics = [
  'lcp',
  'cls',
  'interaction',
  'editorReady',
  'firstTypedPaint',
  'labEventMax',
  'labPaintResponse',
] as const;
const baselineSchema = z.object({
  source: z.literal('main'),
  routeSet: z.literal('foundation-forms-v1'),
  runnerClass: z.literal('ubuntu-latest'),
  probeVersion: z.literal(1),
  values: z
    .array(
      z.object({
        route: z.enum(routes),
        device: z.enum(devices),
        metric: z.enum(metrics),
        value: z.number().finite().nonnegative(),
      }),
    )
    .max(100),
});
const record = z.record(z.string(), z.unknown());
const array = z.array(z.unknown()).max(100);
const numeric = z.number().finite().nonnegative();
const field = (input: unknown, key: string): unknown =>
  record.safeParse(input).data?.[key];
const items = (input: unknown) => array.safeParse(input).data ?? [];
const number = (input: unknown, positive = false) => {
  const value = numeric.safeParse(input).data;
  return value !== undefined && (!positive || value > 0) ? value : null;
};
const display = (input: number | null, digits = 2) =>
  input !== null && Number.isFinite(input) ? input.toFixed(digits) : 'no data';
const median = (values: (number | null)[]) => {
  if (!values.length || values.some((value) => value === null)) return null;
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  const lower = sorted[Math.floor((sorted.length - 1) / 2)];
  const upper = sorted[Math.floor(sorted.length / 2)];
  return lower === undefined || upper === undefined
    ? null
    : lower + (upper - lower) / 2;
};

export function formatPerfSummary(input: {
  sizes?: unknown;
  foundation?: unknown;
  lighthouse?: unknown;
  forms?: unknown[];
  baseline?: unknown;
  runnerClass?: unknown;
  interactionRuns?: Partial<Record<(typeof devices)[number], unknown>>;
}) {
  const lines = [
    '## Performance diagnostics',
    '',
    'Missing or incomplete evidence: no data. kB = 1000 bytes. Existing gates are unchanged.',
    '',
    '### Initial JavaScript (gzip, page and ancestor layouts)',
    '| Route | kB | Limit kB | Headroom kB |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const page of pages) {
    const matches = items(input.sizes).filter(
      (row) => field(row, 'name') === `${page} initial JavaScript (PERF-04)`,
    );
    const bytes =
      matches.length === 1 ? number(field(matches[0], 'size')) : null;
    const limit =
      page === '/(app)/vacancies/new/page' ||
      page === '/(app)/vacancies/[vacancyId]/edit/page'
        ? 185
        : 180;
    lines.push(
      `| ${page} | ${display(bytes === null ? null : bytes / 1000)} | ${limit} | ${display(bytes === null ? null : limit - bytes / 1000)} |`,
    );
  }
  lines.push(
    '',
    '### Lighthouse medians (three cold runs)',
    '| Route | Device | LCP ms | CLS | TBT ms (diagnostic) |',
    '| --- | --- | ---: | ---: | ---: |',
  );
  for (const route of routes.slice(0, 5))
    for (const device of devices) {
      const row = field(input.lighthouse, `${device}${route}`);
      const samples = items(field(row, 'samples'));
      const valid =
        field(input.lighthouse, 'probeVersion') === 1 && samples.length === 3;
      const metric = (key: 'lcp' | 'cls' | 'tbt') =>
        valid
          ? median(
              samples.map((sample) =>
                number(field(sample, key), key === 'lcp'),
              ),
            )
          : null;
      lines.push(
        `| ${route} | ${device} | ${display(metric('lcp'))} | ${display(metric('cls'), 4)} | ${display(metric('tbt'))} |`,
      );
    }
  const baseline = baselineSchema.safeParse(input.baseline).data;
  const comparable = input.runnerClass === 'ubuntu-latest' && baseline;
  lines.push(
    '',
    '### Runtime probe medians',
    'Lab interaction metrics are event/paint proxies; field INP is not measured.',
    '| Route | Device | Metric | Median (ms, CLS unitless) | Delta to main |',
    '| --- | --- | --- | ---: | ---: |',
  );
  for (const route of routes)
    for (const device of devices) {
      const foundation = route.startsWith('/');
      const group = foundation
        ? field(field(input.foundation, device), route)
        : (input.forms ?? []).find(
            (group) =>
              field(group, 'route') === route &&
              field(group, 'device') === device,
          );
      const samples = items(field(group, 'samples'));
      const complete = foundation
        ? field(input.foundation, 'probeVersion') === 1 && samples.length === 3
        : field(group, 'probeVersion') === 1 &&
          samples.length === 5 &&
          samples.every(
            (sample) =>
              field(sample, 'success') === 1 &&
              field(sample, 'stage') === 'complete',
          );
      for (const metric of metrics) {
        if (
          foundation
            ? !['lcp', 'cls', 'interaction'].includes(metric)
            : metric === 'interaction'
        )
          continue;
        const values = samples.flatMap((sample) =>
          metric === 'labPaintResponse'
            ? items(field(sample, 'paintResponses')).length === 6
              ? items(field(sample, 'paintResponses')).map((value) =>
                  number(value, true),
                )
              : [null]
            : [
                number(
                  field(sample, metric),
                  metric !== 'cls' && metric !== 'labEventMax',
                ),
              ],
        );
        const value = complete ? median(values) : null;
        const matches = comparable
          ? baseline.values.filter(
              (row) =>
                row.route === route &&
                row.device === device &&
                row.metric === metric,
            )
          : [];
        const previous = matches.length === 1 ? matches[0]?.value : undefined;
        const delta =
          value !== null &&
          previous !== undefined &&
          (metric === 'cls' || metric === 'labEventMax' || previous > 0)
            ? value - previous
            : null;
        lines.push(
          `| ${route} | ${device} | ${metric} | ${display(value, metric === 'cls' ? 4 : 2)} | ${display(delta, metric === 'cls' ? 4 : 2)} |`,
        );
      }
    }
  lines.push(
    '',
    '### Theme menu interaction maximum of three samples (ms)',
    '| Route | Device | Open | Select | Gate value |',
    '| --- | --- | ---: | ---: | ---: |',
  );
  for (const route of routes.slice(0, 5))
    for (const device of devices) {
      const samples = items(
        field(
          field(field(input.interactionRuns?.[device], device), route),
          'samples',
        ),
      );
      const maximum = (key: 'open' | 'select' | 'interaction') => {
        const values = samples.map((sample) => number(field(sample, key)));
        return values.length === 3 && values.every((value) => value !== null)
          ? Math.max(...values)
          : null;
      };
      lines.push(
        `| ${route} | ${device} | ${display(maximum('open'))} | ${display(maximum('select'))} | ${display(maximum('interaction'))} |`,
      );
    }
  lines.push(
    '',
    'Delta requires a local main baseline with matching route set, runner class and probe version; otherwise no data.',
    '',
  );
  return lines.join('\n');
}

async function readJson(path: string): Promise<unknown> {
  try {
    const handle = await open(path, 'r');
    try {
      if ((await handle.stat()).size > 1_000_000) return null;
      const buffer = Buffer.alloc(1_000_001);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return bytesRead > 1_000_000
        ? null
        : JSON.parse(buffer.toString('utf8', 0, bytesRead));
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

function command(
  args: string[],
  acceptBudgetFailure = false,
): Promise<string | null> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      args,
      { timeout: 10_000, maxBuffer: 1_000_000 },
      (error, stdout) => {
        done(
          !error || (acceptBudgetFailure && error.code === 1) ? stdout : null,
        );
      },
    );
  });
}

async function sizeEvidence(): Promise<unknown> {
  if ((await command(['scripts/client-size-config.mjs'])) === null) return null;
  const output = await command(
    [
      'node_modules/size-limit/bin.js',
      '--config',
      '.cache/client-size-limit.json',
      '--json',
    ],
    true,
  );
  try {
    return output === null ? null : JSON.parse(output);
  } catch {
    return null;
  }
}

const interactionRun = (device: (typeof devices)[number]) =>
  readJson(
    `tests/perf/results/${device}-production-rendering-and-interaction-PERF-03-C06-.json`,
  );

export async function writePerfSummary() {
  const [sizes, foundation, lighthouse, baseline, desktop, mobile, ...forms] =
    await Promise.all([
      sizeEvidence(),
      readJson('tests/perf/results/foundation.json'),
      readJson('tests/perf/results/lighthouse/summary.json'),
      readJson('.cache/perf-main-baseline.json'),
      interactionRun('desktop'),
      interactionRun('mobile-4g'),
      ...devices.flatMap((device) =>
        ['create', 'draft'].map((route) =>
          readJson(`.cache/d117-perf-${device}-${route}.json`),
        ),
      ),
    ]);
  const summary = formatPerfSummary({
    sizes,
    foundation,
    lighthouse,
    baseline,
    forms,
    interactionRuns: { desktop, 'mobile-4g': mobile },
    runnerClass: process.env.PERF_SUMMARY_RUNNER_CLASS,
  });
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  process.stdout.write(summary);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await writePerfSummary().catch(() => {
    process.stderr.write('Performance summary unavailable.\n');
  });
}
