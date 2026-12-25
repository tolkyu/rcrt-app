import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatPerfSummary } from '../../scripts/perf-summary';

const sample = { lcp: 100, cls: 0, interaction: 20 };
const foundation = {
  probeVersion: 1,
  desktop: {
    '/profile': {
      samples: [sample, { ...sample, lcp: 300 }, { ...sample, lcp: 200 }],
    },
  },
};
const baseline = {
  source: 'main',
  routeSet: 'foundation-forms-v1',
  runnerClass: 'ubuntu-latest',
  probeVersion: 1,
  values: [{ route: '/profile', device: 'desktop', metric: 'lcp', value: 150 }],
};

describe('numeric performance summary boundary', () => {
  it('publishes exactly the same validated text to stdout and the step summary', () => {
    const cache = resolve('.cache');
    mkdirSync(cache, { recursive: true });
    const directory = mkdtempSync(join(cache, 'perf-stdout-'));
    if (!resolve(directory).startsWith(`${cache}${sep}`))
      throw new Error('Fixture is outside the task cache');
    try {
      const summaryFile = join(directory, 'summary.md');
      const result = spawnSync(
        process.execPath,
        [
          resolve('node_modules/tsx/dist/cli.mjs'),
          resolve('scripts/perf-summary.ts'),
        ],
        {
          cwd: directory,
          encoding: 'utf8',
          timeout: 10_000,
          maxBuffer: 1_000_000,
          env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
        },
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      expect(result.stdout).toBe(readFileSync(summaryFile, 'utf8'));
      expect(result.stdout).toBe(formatPerfSummary({}));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 15_000);

  it('renders fixed routes, deterministic size arithmetic, zero CLS and numeric medians', () => {
    const output = formatPerfSummary({
      foundation,
      sizes: [
        {
          name: '/(app)/profile/page initial JavaScript (PERF-04)',
          size: 170_000,
        },
        {
          name: '/(app)/vacancies/new/page initial JavaScript (PERF-04)',
          size: 186_000,
        },
      ],
      lighthouse: {
        probeVersion: 1,
        'desktop/profile': {
          lcp: 123,
          cls: 0,
          tbt: 0,
          samples: Array.from({ length: 3 }, () => ({
            lcp: 123,
            cls: 0,
            tbt: 0,
          })),
        },
      },
    });
    expect(output).toContain('| /(app)/profile/page | 170.00 | 180 | 10.00 |');
    expect(output).toContain(
      '| /(app)/vacancies/new/page | 186.00 | 185 | -1.00 |',
    );
    expect(output).toContain('| /profile | desktop | 123.00 | 0.0000 | 0.00 |');
    expect(output).toContain('| /profile | desktop | lcp | 200.00 | no data |');
    expect(output).toContain('| /profile | desktop | cls | 0.0000 | no data |');
  });

  it('derives Lighthouse medians from complete numeric samples, not asserted summaries', () => {
    for (const samples of [
      [],
      [sample, sample],
      [null, {}, 'private@example.test'],
      [{ lcp: NaN, cls: Infinity, tbt: -1 }, null, {}],
    ]) {
      const output = formatPerfSummary({
        lighthouse: {
          probeVersion: 1,
          'desktop/profile': { lcp: 1, cls: 0, tbt: 0, samples },
        },
      });
      expect(output).toContain(
        '| /profile | desktop | no data | no data | no data |',
      );
    }
    expect(
      formatPerfSummary({
        lighthouse: {
          probeVersion: 1,
          'desktop/profile': {
            lcp: 999,
            cls: 999,
            tbt: 999,
            samples: [10, 30, 20].map((lcp) => ({ lcp, cls: 0, tbt: 0 })),
          },
        },
      }),
    ).toContain('| /profile | desktop | 20.00 | 0.0000 | 0.00 |');
  });

  it.each([
    undefined,
    null,
    'private@example.test',
    NaN,
    Infinity,
    -Infinity,
    -1,
    0,
  ])('refuses invalid or missing positive evidence %s', (value) => {
    const output = formatPerfSummary({
      foundation: {
        probeVersion: 1,
        desktop: {
          '/profile': { samples: [sample, sample, { ...sample, lcp: value }] },
        },
      },
    });
    expect(output).toContain(
      '| /profile | desktop | lcp | no data | no data |',
    );
  });

  it('reports the maximum of open and select per route, only for complete runs', () => {
    const run = (samples: unknown[]) => ({
      'mobile-4g': { 'mobile-4g': { '/settings/audit': { samples } } },
    });
    const samples = [
      { open: 40, select: 96, interaction: 96 },
      { open: 120, select: 80, interaction: 120 },
      { open: 56, select: 200, interaction: 200 },
    ];
    expect(formatPerfSummary({ interactionRuns: run(samples) })).toContain(
      '| /settings/audit | mobile-4g | 120.00 | 200.00 | 200.00 |',
    );
    expect(
      formatPerfSummary({ interactionRuns: run(samples.slice(1)) }),
    ).toContain(
      '| /settings/audit | mobile-4g | no data | no data | no data |',
    );
  });

  it('compares only a compatible local main baseline', () => {
    const output = formatPerfSummary({
      foundation,
      baseline,
      runnerClass: 'ubuntu-latest',
    });
    expect(output).toContain('| /profile | desktop | lcp | 200.00 | 50.00 |');
    for (const incompatible of [
      null,
      { ...baseline, source: 'branch' },
      { ...baseline, routeSet: 'other' },
      { ...baseline, runnerClass: 'macos' },
      { ...baseline, probeVersion: 2 },
      { ...baseline, values: [...baseline.values, ...baseline.values] },
    ]) {
      expect(
        formatPerfSummary({
          foundation,
          baseline: incompatible,
          runnerClass: 'ubuntu-latest',
        }),
      ).toContain('| /profile | desktop | lcp | 200.00 | no data |');
    }
    expect(formatPerfSummary({ foundation, baseline })).toContain(
      '| /profile | desktop | lcp | 200.00 | no data |',
    );
  });

  it('requires five complete form samples; missing events never become zero', () => {
    const sample = {
      success: 1,
      stage: 'complete',
      lcp: 200,
      cls: 0,
      editorReady: 250,
      firstTypedPaint: 300,
      labEventMax: null,
      paintResponses: [10, 20, 30, 40, 50, 60],
    };
    const group = {
      probeVersion: 1,
      route: 'draft',
      device: 'desktop',
      samples: Array.from({ length: 5 }, () => sample),
    };
    const output = formatPerfSummary({ forms: [group] });
    expect(output).toContain(
      '| draft | desktop | editorReady | 250.00 | no data |',
    );
    expect(output).toContain(
      '| draft | desktop | labPaintResponse | 35.00 | no data |',
    );
    const extreme = {
      ...group,
      samples: group.samples.map((sample) => ({
        ...sample,
        paintResponses: Array.from({ length: 6 }, () => Number.MAX_VALUE),
      })),
    };
    expect(formatPerfSummary({ forms: [extreme] })).toContain(
      `| draft | desktop | labPaintResponse | ${Number.MAX_VALUE} | no data |`,
    );
    expect(output).toContain(
      '| draft | desktop | labEventMax | no data | no data |',
    );
    for (const samples of [
      [],
      group.samples.slice(1),
      [...group.samples.slice(1), { ...sample, success: 0 }],
    ]) {
      expect(formatPerfSummary({ forms: [{ ...group, samples }] })).toContain(
        '| draft | desktop | editorReady | no data | no data |',
      );
    }
  });

  it('never emits arbitrary strings, fields, keys, errors or nonfinite numbers', () => {
    const hostile =
      'https://private.test/?email=secret@example.test&token=SECRET\n<script>payload</script>|![PII](url)';
    const output = formatPerfSummary({
      sizes: [
        { name: hostile, size: 123 },
        {
          name: '/(app)/profile/page initial JavaScript (PERF-04)',
          size: hostile,
        },
      ],
      foundation: { ...foundation, [hostile]: hostile, errors: hostile },
      lighthouse: {
        probeVersion: 1,
        'desktop/profile': {
          lcp: hostile,
          cls: Infinity,
          tbt: NaN,
          samples: [sample, sample, sample],
          screenshot: hostile,
        },
      },
      forms: [{ route: hostile, device: hostile, samples: [hostile] }],
      baseline: {
        ...baseline,
        values: [
          { route: hostile, device: 'desktop', metric: 'lcp', value: 10 },
        ],
      },
      runnerClass: hostile,
    });
    for (const forbidden of [
      hostile,
      'secret@',
      'SECRET',
      '<script>',
      'payload',
      'Infinity',
      'NaN',
      'screenshot',
    ])
      expect(output).not.toContain(forbidden);
    expect(formatPerfSummary({})).toContain(
      '| /profile | desktop | lcp | no data | no data |',
    );
  });
});
