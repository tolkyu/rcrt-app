import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');

type Theme = 'light' | 'dark';

function declaration(name: string): string {
  for (const prefix of ['', 'color-']) {
    const match = new RegExp(`(?<![\\w-])--${prefix}${name}:\\s*([^;]+);`).exec(
      css,
    );
    if (match) return match[1]!.trim();
  }
  throw new Error(`Token --${name} is not declared`);
}

/** Resolves a token to the hex it paints in a theme: light-dark() pair, plain hex or a var() alias of either. */
function token(name: string, theme: Theme, depth = 0): string {
  if (depth > 5) throw new Error(`Token --${name} aliases in a loop`);
  const value = declaration(name);
  const pair =
    /^light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)$/i.exec(value);
  if (pair) return pair[theme === 'light' ? 1 : 2]!;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const alias = /^var\(--([\w-]+)\)$/.exec(value);
  if (alias) return token(alias[1]!, theme, depth + 1);
  throw new Error(`Token --${name} is not a colour: ${value}`);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const [hi, lo] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  ) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('urgent vacancy badge contrast [STORY-VAC-04-4, D97]', () => {
  it.each(['light', 'dark'] as const)(
    'text on the soft destructive background is at least 4.5:1 in the %s theme',
    (theme) => {
      expect(
        contrast(
          token('error-text', theme),
          token('destructive-subtle', theme),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['light', 'dark'] as const)(
    'the neutral closed-vacancy label is at least 4.5:1 in the %s theme',
    (theme) => {
      expect(
        contrast(
          token('muted-foreground-strong', theme),
          token('surface-muted', theme),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('urgent row tint pairs [STORY-VAC-04-4, UX vacancies-list urgency section 3]', () => {
  it('derives the hover token and maps it into the Tailwind theme', () => {
    expect(token('destructive-subtle-hover', 'light').toLowerCase()).toBe(
      '#fbdcdc',
    );
    expect(token('destructive-subtle-hover', 'dark').toLowerCase()).toBe(
      '#47292f',
    );
    expect(css).toContain(
      '--color-destructive-subtle-hover: var(--destructive-subtle-hover);',
    );
  });

  const textPairs = [
    ['foreground', 'destructive-subtle'],
    ['foreground', 'destructive-subtle-hover'],
    ['error-text', 'destructive-subtle-hover'],
    ['error-text', 'primary-subtle'],
    ['muted-foreground-strong', 'destructive-subtle'],
    ['muted-foreground-strong', 'destructive-subtle-hover'],
    ['muted-foreground-strong', 'primary-subtle'],
    ['muted-foreground', 'destructive-subtle'],
    ['muted-foreground', 'destructive-subtle-hover'],
    ['link', 'destructive-subtle'],
  ] as const;

  it.each(
    textPairs.flatMap(([foreground, background]) =>
      (['light', 'dark'] as const).map(
        (theme) => [foreground, background, theme] as const,
      ),
    ),
  )(
    '%s on %s is at least 4.5:1 in the %s theme',
    (foreground, background, theme) => {
      expect(
        contrast(token(foreground, theme), token(background, theme)),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['light', 'dark'] as const)(
    'the red edge and badge border are at least 3:1 on the tint and the surface in the %s theme',
    (theme) => {
      for (const background of ['destructive-subtle', 'surface'])
        expect(
          contrast(token('urgent-marker', theme), token(background, theme)),
        ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each(['light', 'dark'] as const)(
    'keeps the red edge at 3:1 on the hover tint in the %s theme',
    (theme) =>
      expect(
        contrast(
          token('urgent-marker', theme),
          token('destructive-subtle-hover', theme),
        ),
      ).toBeGreaterThanOrEqual(3),
  );
});

describe('status tones on soft fills [UI foundation F1, design-system §1.2]', () => {
  const tones = ['success', 'warning', 'info'] as const;

  it.each(
    tones.flatMap((tone) =>
      (['light', 'dark'] as const).map((theme) => [tone, theme] as const),
    ),
  )(
    '%s text on its subtle fill is at least 4.5:1 in the %s theme',
    (tone, theme) => {
      expect(
        contrast(token(`${tone}-text`, theme), token(`${tone}-subtle`, theme)),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(
    (['success', 'warning', 'error', 'info'] as const).flatMap((tone) =>
      (['light', 'dark'] as const).map((theme) => [tone, theme] as const),
    ),
  )(
    'the %s status dot is at least 3:1 on the surface in the %s theme',
    (tone, theme) => {
      expect(
        contrast(token(tone, theme), token('surface', theme)),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it('maps every subtle and info token into the Tailwind colour theme', () => {
    for (const name of [
      'success-subtle',
      'warning-subtle',
      'info',
      'info-subtle',
      'info-text',
    ])
      expect(css).toContain(`--color-${name}: var(--${name});`);
  });
});

describe('brand tokens in both themes [UI foundation F1, ui-foundation §0 finding 7]', () => {
  it.each(['light', 'dark'] as const)(
    'the brand accent is at least 3:1 on surface, background and selected rows in the %s theme',
    (theme) => {
      for (const surface of ['surface', 'background', 'primary-subtle'])
        expect(
          contrast(token('brand', theme), token(surface, theme)),
        ).toBeGreaterThanOrEqual(3);
    },
  );

  it('uses the approved #A5A0FF accent on dark', () => {
    expect(token('brand', 'dark').toLowerCase()).toBe('#a5a0ff');
  });

  it.each(['light', 'dark'] as const)(
    'filled primary buttons keep their text at 4.5:1 in the %s theme',
    (theme) => {
      expect(
        contrast(token('primary-foreground', theme), token('primary', theme)),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(['light', 'dark'] as const)(
    'the logo tile glyph (large bold text) is at least 3:1 on the brand fill in the %s theme',
    (theme) => {
      expect(
        contrast(
          token('primary-foreground', theme),
          token('brand-fill', theme),
        ),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it('links stay at 4.5:1 on dark surfaces', () => {
    for (const surface of ['surface', 'background', 'primary-subtle'])
      expect(
        contrast(token('link', 'dark'), token(surface, 'dark')),
      ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('badge text pairs [UI foundation F2]', () => {
  it.each(['light', 'dark'] as const)(
    'brand, neutral and outlined info text is at least 4.5:1 in the %s theme',
    (theme) => {
      const pairs = [
        ['link', 'primary-subtle'],
        ['muted-foreground-strong', 'surface-muted'],
        ['muted-foreground-strong', 'surface'],
        ['info-text', 'surface'],
        ['info-text', 'background'],
      ] as const;
      for (const [foreground, background] of pairs)
        expect(
          contrast(token(foreground, theme), token(background, theme)),
        ).toBeGreaterThanOrEqual(4.5);
    },
  );
});

// Machine-check data copied from docs/ux/design-v2-errata.md §5.4 (index 0 light, 1 dark).
const V2_TOKENS = {
  background: ['#F6F7FA', '#0E1118'],
  surface: ['#FFFFFF', '#161B25'],
  'surface-subtle': ['#F2F4F8', '#1C2330'],
  foreground: ['#172033', '#EDF0F7'],
  muted: ['#EDF0F5', '#232B39'],
  'muted-foreground': ['#526078', '#AAB4C7'],
  border: ['#E1E5ED', '#303A4B'],
  input: ['#78859A', '#738199'],
  skeleton: ['#E9EEF4', '#1C2433'],
  primary: ['#5145CD', '#A5A0FF'],
  'primary-hover': ['#4438B5', '#B8B4FF'],
  'primary-active': ['#382E9C', '#C9C6FF'],
  'primary-foreground': ['#FFFFFF', '#151329'],
  ring: ['#5145CD', '#B5B1FF'],
  accent: ['#EEEDFC', '#2B2948'],
  'accent-foreground': ['#4338A8', '#C8C5FF'],
  destructive: ['#B91C1C', '#E02A2A'],
  'destructive-hover': ['#991B1B', '#D82727'],
  'destructive-foreground': ['#FFFFFF', '#FFFFFF'],
  'destructive-text': ['#B91C1C', '#FCA5A5'],
  'destructive-bg': ['#FEECEC', '#42252C'],
  'destructive-subtle-hover': ['#FBDCDC', '#47292F'],
  'urgent-bg': ['#FEF2F2', '#3A2129'],
  'urgent-marker': ['#B91C1C', '#F87171'],
  success: ['#159B44', '#4ADE80'],
  'success-text': ['#166534', '#86EFAC'],
  'success-bg': ['#E9F7EE', '#18382A'],
  warning: ['#CB6B05', '#FBBF24'],
  'warning-text': ['#92400E', '#FCD34D'],
  'warning-bg': ['#FFF3D9', '#392C17'],
  info: ['#2563EB', '#60A5FA'],
  'info-text': ['#1D4ED8', '#93C5FD'],
  'info-bg': ['#EEF2FF', '#1E2240'],
  error: ['#DC2626', '#F87171'],
  tooltip: ['#172033', '#EDF0F7'],
  'tooltip-foreground': ['#FFFFFF', '#172033'],
  'chart-1': ['#5145CD', '#A5A0FF'],
  'chart-2': ['#007D9E', '#55D2EF'],
  'chart-3': ['#AD347C', '#F19BCF'],
  'chart-4': ['#A66B00', '#F4C65B'],
  'chart-5': ['#087F68', '#65D9BD'],
  'stage-new': ['#64748B', '#6E7F96'],
  'stage-new-bg': ['#F1F5F9', '#242B37'],
  'stage-new-fg': ['#334155', '#CBD5E1'],
  'stage-in-work': ['#0284C7', '#0284C7'],
  'stage-in-work-bg': ['#E0F2FE', '#132C3F'],
  'stage-in-work-fg': ['#075985', '#7DD3FC'],
  'stage-submitted': ['#7C3AED', '#8B5CF6'],
  'stage-submitted-bg': ['#EDE9FE', '#292546'],
  'stage-submitted-fg': ['#5B21B6', '#C4B5FD'],
  'stage-interview': ['#2563EB', '#3374F2'],
  'stage-interview-bg': ['#DBEAFE', '#1B2946'],
  'stage-interview-fg': ['#1E40AF', '#93C5FD'],
  'stage-polygraph': ['#CB6B05', '#D97706'],
  'stage-polygraph-bg': ['#FEF3C7', '#352A20'],
  'stage-polygraph-fg': ['#92400E', '#FCD34D'],
  'stage-offer': ['#DB2777', '#E1337F'],
  'stage-offer-bg': ['#FCE7F3', '#361F33'],
  'stage-offer-fg': ['#9D174D', '#F9A8D4'],
  'stage-probation': ['#0D9488', '#0D9488'],
  'stage-probation-bg': ['#CCFBF1', '#152E35'],
  'stage-probation-fg': ['#115E59', '#5EEAD4'],
  'stage-passed': ['#159B44', '#16A34A'],
  'stage-passed-bg': ['#DCFCE7', '#16312B'],
  'stage-passed-fg': ['#166534', '#86EFAC'],
  'stage-rejected': ['#DC2626', '#E63232'],
  'stage-rejected-bg': ['#FEE2E2', '#371F27'],
  'stage-rejected-fg': ['#991B1B', '#FCA5A5'],
  'stage-withdrawn': ['#71717A', '#7C7C86'],
  'stage-withdrawn-bg': ['#F4F4F5', '#262B35'],
  'stage-withdrawn-fg': ['#3F3F46', '#D4D4D8'],
  'stage-failed': ['#E11D48', '#E5294F'],
  'stage-failed-bg': ['#FFE4E6', '#371D2C'],
  'stage-failed-fg': ['#9F1239', '#FDA4AF'],
} as const satisfies Record<string, readonly [string, string]>;

const V2_PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ['foreground', 'background', 4.5],
  ['foreground', 'surface', 4.5],
  ['foreground', 'surface-subtle', 4.5],
  ['foreground', 'muted', 4.5],
  ['foreground', 'accent', 4.5],
  ['foreground', 'urgent-bg', 4.5],
  ['foreground', 'destructive-subtle-hover', 4.5],
  ['foreground', 'success-bg', 4.5],
  ['foreground', 'warning-bg', 4.5],
  ['foreground', 'info-bg', 4.5],
  ['foreground', 'destructive-bg', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'surface', 4.5],
  ['muted-foreground', 'surface-subtle', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['muted-foreground', 'accent', 4.5],
  ['muted-foreground', 'urgent-bg', 4.5],
  ['muted-foreground', 'destructive-subtle-hover', 4.5],
  ['primary', 'surface', 4.5],
  ['primary', 'background', 4.5],
  ['primary', 'surface-subtle', 4.5],
  ['primary', 'muted', 4.5],
  ['primary', 'accent', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['primary-foreground', 'primary-hover', 4.5],
  ['primary-foreground', 'primary-active', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['accent-foreground', 'surface', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  ['destructive-foreground', 'destructive-hover', 4.5],
  ['destructive-text', 'surface', 4.5],
  ['destructive-text', 'background', 4.5],
  ['destructive-text', 'muted', 4.5],
  ['destructive-text', 'destructive-bg', 4.5],
  ['destructive-text', 'destructive-subtle-hover', 4.5],
  ['destructive-text', 'urgent-bg', 4.5],
  ['success-text', 'surface', 4.5],
  ['success-text', 'success-bg', 4.5],
  ['warning-text', 'surface', 4.5],
  ['warning-text', 'warning-bg', 4.5],
  ['info-text', 'surface', 4.5],
  ['info-text', 'info-bg', 4.5],
  ['tooltip-foreground', 'tooltip', 4.5],
  ['stage-new-fg', 'stage-new-bg', 4.5],
  ['stage-in-work-fg', 'stage-in-work-bg', 4.5],
  ['stage-submitted-fg', 'stage-submitted-bg', 4.5],
  ['stage-interview-fg', 'stage-interview-bg', 4.5],
  ['stage-polygraph-fg', 'stage-polygraph-bg', 4.5],
  ['stage-offer-fg', 'stage-offer-bg', 4.5],
  ['stage-probation-fg', 'stage-probation-bg', 4.5],
  ['stage-passed-fg', 'stage-passed-bg', 4.5],
  ['stage-rejected-fg', 'stage-rejected-bg', 4.5],
  ['stage-withdrawn-fg', 'stage-withdrawn-bg', 4.5],
  ['stage-failed-fg', 'stage-failed-bg', 4.5],
  ['stage-new', 'stage-new-bg', 3],
  ['stage-in-work', 'stage-in-work-bg', 3],
  ['stage-submitted', 'stage-submitted-bg', 3],
  ['stage-interview', 'stage-interview-bg', 3],
  ['stage-polygraph', 'stage-polygraph-bg', 3],
  ['stage-offer', 'stage-offer-bg', 3],
  ['stage-probation', 'stage-probation-bg', 3],
  ['stage-passed', 'stage-passed-bg', 3],
  ['stage-rejected', 'stage-rejected-bg', 3],
  ['stage-withdrawn', 'stage-withdrawn-bg', 3],
  ['stage-failed', 'stage-failed-bg', 3],
  ['stage-new', 'muted', 3],
  ['stage-in-work', 'muted', 3],
  ['stage-submitted', 'muted', 3],
  ['stage-interview', 'muted', 3],
  ['stage-polygraph', 'muted', 3],
  ['stage-offer', 'muted', 3],
  ['stage-probation', 'muted', 3],
  ['stage-passed', 'muted', 3],
  ['stage-rejected', 'muted', 3],
  ['stage-withdrawn', 'muted', 3],
  ['stage-failed', 'muted', 3],
  ['input', 'background', 3],
  ['input', 'surface', 3],
  ['input', 'surface-subtle', 3],
  ['input', 'muted', 3],
  ['ring', 'background', 3],
  ['ring', 'surface', 3],
  ['ring', 'surface-subtle', 3],
  ['ring', 'muted', 3],
  ['destructive', 'background', 3],
  ['destructive', 'surface', 3],
  ['destructive', 'surface-subtle', 3],
  ['destructive', 'muted', 3],
  ['destructive-hover', 'background', 3],
  ['destructive-hover', 'surface', 3],
  ['destructive-hover', 'surface-subtle', 3],
  ['success', 'background', 3],
  ['success', 'surface', 3],
  ['success', 'surface-subtle', 3],
  ['success', 'muted', 3],
  ['warning', 'background', 3],
  ['warning', 'surface', 3],
  ['warning', 'surface-subtle', 3],
  ['warning', 'muted', 3],
  ['info', 'background', 3],
  ['info', 'surface', 3],
  ['info', 'surface-subtle', 3],
  ['info', 'muted', 3],
  ['error', 'background', 3],
  ['error', 'surface', 3],
  ['error', 'surface-subtle', 3],
  ['error', 'muted', 3],
  ['urgent-marker', 'urgent-bg', 3],
  ['urgent-marker', 'surface', 3],
  ['primary', 'urgent-bg', 3],
  ['chart-1', 'surface', 3],
  ['chart-2', 'surface', 3],
  ['chart-3', 'surface', 3],
  ['chart-4', 'surface', 3],
  ['chart-5', 'surface', 3],
  ['chart-1', 'surface-subtle', 3],
  ['chart-2', 'surface-subtle', 3],
  ['chart-3', 'surface-subtle', 3],
  ['chart-4', 'surface-subtle', 3],
  ['chart-5', 'surface-subtle', 3],
];

const THEMES = ['light', 'dark'] as const;

describe('v2 palette [design-v2-errata §4, §5.4]', () => {
  it.each(Object.entries(V2_TOKENS))(
    '%s paints the approved light and dark value',
    (name, [light, dark]) => {
      expect(token(name, 'light').toLowerCase()).toBe(light.toLowerCase());
      expect(token(name, 'dark').toLowerCase()).toBe(dark.toLowerCase());
    },
  );

  it.each(
    V2_PAIRS.flatMap(([foreground, background, minimum]) =>
      THEMES.map((theme) => [foreground, background, minimum, theme] as const),
    ),
  )(
    '%s on %s is at least %s:1 in the %s theme',
    (foreground, background, minimum, theme) => {
      expect(
        contrast(token(foreground, theme), token(background, theme)),
      ).toBeGreaterThanOrEqual(minimum);
    },
  );

  it('keeps the eleven stage names and maps every new token into the Tailwind theme', () => {
    for (const name of Object.keys(V2_TOKENS))
      if (!name.startsWith('stage-'))
        expect(css).toContain(`--color-${name}: var(--${name});`);
    for (const stage of [
      'new',
      'in-work',
      'submitted',
      'interview',
      'polygraph',
      'offer',
      'probation',
      'passed',
      'rejected',
      'withdrawn',
      'failed',
    ])
      expect(css).toContain(`--color-stage-${stage}-bg:`);
  });
});

describe('retired names alias the v2 tokens [design-v2-errata §4.6]', () => {
  it.each([
    ['brand', 'primary'],
    ['brand-fill', 'primary'],
    ['link', 'primary'],
    ['primary-subtle', 'accent'],
    ['muted-foreground-strong', 'muted-foreground'],
    ['surface-muted', 'muted'],
    ['success-subtle', 'success-bg'],
    ['warning-subtle', 'warning-bg'],
    ['info-subtle', 'info-bg'],
    ['destructive-subtle', 'destructive-bg'],
    ['error-text', 'destructive-text'],
    ['now-line', 'error'],
    ['cyan', 'chart-2'],
    ['magenta', 'chart-3'],
    ['yellow', 'chart-4'],
  ] as const)('%s follows %s in both themes', (oldName, target) => {
    for (const theme of THEMES)
      expect(token(oldName, theme)).toBe(token(target, theme));
  });

  it.each(THEMES)(
    'the menu highlight (accent) and hover (muted) both stand out from the popover and card surface in the %s theme',
    (theme) => {
      for (const tint of ['accent', 'muted'])
        expect(
          contrast(token(tint, theme), token('surface', theme)),
        ).toBeGreaterThanOrEqual(1.1);
    },
  );
});

function blend(foreground: string, background: string, alpha: number): string {
  const channels = [1, 3, 5].map((i) => {
    const front = parseInt(foreground.slice(i, i + 2), 16);
    const back = parseInt(background.slice(i, i + 2), 16);
    return Math.round(front * alpha + back * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

describe('opacity variants keep their text at 4.5:1 on the effective colour [design-v2-errata §5]', () => {
  const surfaces = ['surface', 'background', 'surface-subtle', 'muted'];

  it.each(THEMES)(
    'destructive button hover (bg-destructive/90) with its text in the %s theme',
    (theme) => {
      for (const surface of surfaces)
        expect(
          contrast(
            token('destructive-foreground', theme),
            blend(token('destructive', theme), token(surface, theme), 0.9),
          ),
        ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(THEMES)(
    'soft destructive and secondary hovers (/80) with their text in the %s theme',
    (theme) => {
      for (const surface of ['surface', 'background']) {
        expect(
          contrast(
            token('destructive-text', theme),
            blend(token('destructive-bg', theme), token(surface, theme), 0.8),
          ),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(
            token('primary', theme),
            blend(token('accent', theme), token(surface, theme), 0.8),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each(THEMES)(
    'warning tints (/10, /15) keep foreground, muted and warning text in the %s theme',
    (theme) => {
      for (const alpha of [0.1, 0.15])
        for (const surface of ['surface', 'background'])
          for (const text of ['foreground', 'muted-foreground', 'warning-text'])
            expect(
              contrast(
                token(text, theme),
                blend(token('warning', theme), token(surface, theme), alpha),
              ),
            ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
