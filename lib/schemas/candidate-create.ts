import { z } from 'zod';
import { CANDIDATE_SOURCE_CHANNELS } from '../candidate-options';
import {
  parseEmail,
  parseLinkedin,
  parsePhone,
  parsePortfolioUrl,
  parseTelegram,
  type ContactKey,
} from '../candidate-contacts';
import { foldSearch } from '../candidate-search';
import { normalizePositionName as collapseWhitespace } from '../position-name';
import { VACANCY_SALARY_CURRENCIES } from '../vacancy-options';
import { hasOnlyVisibleChars } from '../visible-text';
import { richTextDocSchema } from './rich-text';
import { uuid } from './uuid';

export const CANDIDATE_NAME_MIN = 2;
export const CANDIDATE_NAME_MAX = 200;
export const CANDIDATE_TEXT_MAX = 200;
export const CANDIDATE_TAG_MAX = 30;
export const CANDIDATE_TAGS_MAX = 20;
export const CANDIDATE_PORTFOLIO_MAX = 5;
export const CONSENT_DATE_MIN = '1900-01-01';
export const CANDIDATE_WRITE_RATE_LIMIT = {
  perUser: 30,
  windowSeconds: 60,
} as const;

const line = (min: number, max: number) =>
  z
    .string()
    .refine(hasOnlyVisibleChars, 'invalid_chars')
    .overwrite(collapseWhitespace)
    .min(min)
    .max(max);

const contact = (parse: (raw: string) => ContactKey | null, max: number) =>
  z
    .string()
    .max(max)
    .transform((raw, ctx) => {
      const parsed = parse(raw);
      if (parsed === null) {
        ctx.addIssue({ code: 'custom', message: 'invalid_contact' });
        return z.NEVER;
      }
      return parsed;
    });

const tags = z
  .array(line(1, CANDIDATE_TAG_MAX))
  .max(CANDIDATE_TAGS_MAX)
  .transform((list) => {
    const seen = new Set<string>();
    return list.filter((tag) => {
      const key = foldSearch(tag);
      return seen.has(key) ? false : Boolean(seen.add(key));
    });
  });

const minorUnits = z.string().regex(/^[1-9]\d{0,14}$/);

export const createCandidateSchema = z
  .object({
    verticalId: uuid,
    sourcerId: uuid.optional().meta({
      description:
        'Admin only, and required for an Admin (D140, D51): an active Recruiter or Head Recruiter of the vertical. Any other caller is the sourcer and a value is a 400.',
    }),
    fullName: line(2, CANDIDATE_NAME_MAX),
    email: contact(parseEmail, 254).nullish(),
    phone: contact(parsePhone, 40).nullish().meta({
      description:
        'A number without a country code is Ukrainian (+380, D140); stored as E.164.',
    }),
    telegram: contact(parseTelegram, 100).nullish(),
    linkedinUrl: contact(parseLinkedin, 2048).nullish(),
    portfolioUrls: z
      .array(
        z.string().transform((raw, ctx) => {
          const href = parsePortfolioUrl(raw);
          if (href === null) {
            ctx.addIssue({ code: 'custom', message: 'invalid_url' });
            return z.NEVER;
          }
          return href;
        }),
      )
      .max(CANDIDATE_PORTFOLIO_MAX)
      .transform((list) => [...new Set(list)])
      .optional(),
    location: line(1, CANDIDATE_TEXT_MAX).nullish(),
    currentCompany: line(1, CANDIDATE_TEXT_MAX).nullish(),
    currentTitle: line(1, CANDIDATE_TEXT_MAX).nullish(),
    expectedSalary: z
      .object({
        amountMinor: minorUnits,
        currency: z.enum(VACANCY_SALARY_CURRENCIES),
      })
      .strict()
      .nullish(),
    summaryDoc: richTextDocSchema.nullish(),
    tags: tags.optional(),
    sourceChannel: z.enum(CANDIDATE_SOURCE_CHANNELS).nullish(),
    consentGivenOn: z.iso
      .date()
      .refine((day) => day >= CONSENT_DATE_MIN, 'invalid_date')
      .nullish()
      .meta({
        description:
          'Kyiv calendar date of the consent; earlier dates are allowed, a future one is a 400 (D140).',
      }),
  })
  .strict()
  .meta({ id: 'CreateCandidate' });
export type CreateCandidateInput = z.output<typeof createCandidateSchema>;
