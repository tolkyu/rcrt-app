import type { RichTextDoc } from '@/lib/schemas/rich-text';

export const OFFER_TEMPLATE_FIELDS = {
  candidateName: 'ПІБ кандидата',
  position: 'посада',
  vertical: 'вертикаль',
  salary: 'зарплата',
  currency: 'валюта',
  grossNet: 'брутто/нетто',
  payPeriod: 'період',
  startDate: 'дата виходу',
  probation: 'випробувальний термін',
  additionalTerms: 'додаткові умови',
  letterDate: 'дата листа',
  validThrough: 'дійсна до',
  signerName: 'ПІБ керівника HR',
  companyName: 'назва компанії',
} as const;

export type OfferTemplateField = keyof typeof OFFER_TEMPLATE_FIELDS;
export type OfferTemplateValues = Readonly<Record<OfferTemplateField, string>>;

type Block = RichTextDoc['content'][number];
type Paragraph = Extract<Block, { type: 'paragraph' }>;
type Inline = NonNullable<Paragraph['content']>[number];
type TextNode = Extract<Inline, { type: 'text' }>;

export const OFFER_TEMPLATE_MAX_FIELDS = 30;

const TOKEN = /\{\{([^{}]*)\}\}/g;
const STRAY_BRACES = /\{\{|\}\}/g;

const fieldByName = new Map<string, OfferTemplateField>(
  Object.entries(OFFER_TEMPLATE_FIELDS).map(([field, name]) => [
    name,
    field as OfferTemplateField,
  ]),
);

const fieldOf = (name: string) =>
  fieldByName.get(name.normalize('NFC').replace(/\s+/g, ' ').trim());

export const offerTemplateToken = (field: OfferTemplateField) =>
  `{{${OFFER_TEMPLATE_FIELDS[field]}}}`;

function mapRuns(
  content: readonly Inline[],
  mapRun: (run: readonly TextNode[]) => Inline[],
): Inline[] {
  const result: Inline[] = [];
  let run: TextNode[] = [];
  for (const node of content) {
    if (node.type === 'text') run.push(node);
    else {
      result.push(...mapRun(run), node);
      run = [];
    }
  }
  result.push(...mapRun(run));
  return result;
}

function mapInline(
  doc: RichTextDoc,
  mapRun: (run: readonly TextNode[]) => Inline[],
): RichTextDoc {
  const block = <T extends { content?: Inline[] }>(node: T): T =>
    node.content
      ? { ...node, content: mapRuns(node.content, mapRun) }
      : { ...node };
  return {
    type: 'doc',
    content: doc.content.map((node) =>
      node.type === 'paragraph' || node.type === 'heading'
        ? block(node)
        : {
            ...node,
            content: node.content.map((item) => ({
              ...item,
              content: item.content.map(block),
            })),
          },
    ),
  };
}

export function unknownOfferTokens(doc: RichTextDoc): string[] {
  const unknown = new Set<string>();
  mapInline(doc, (run) => {
    const rest = run
      .map((node) => node.text)
      .join('')
      .replace(TOKEN, (token, name: string) => {
        if (!fieldOf(name)) unknown.add(token);
        return '\u0000';
      });
    for (const braces of rest.match(STRAY_BRACES) ?? []) unknown.add(braces);
    return [...run];
  });
  return [...unknown];
}

export function offerTemplateRuns(doc: RichTextDoc): string[] {
  const runs: string[] = [];
  mapInline(doc, (run) => {
    if (run.length) runs.push(run.map((node) => node.text).join(''));
    return [...run];
  });
  return runs;
}

export const hasTooManyOfferFields = (doc: RichTextDoc): boolean =>
  offerTemplateRuns(doc).reduce(
    (count, run) => count + (run.match(TOKEN)?.length ?? 0),
    0,
  ) > OFFER_TEMPLATE_MAX_FIELDS;

export const usesOfferField = (
  doc: RichTextDoc,
  field: OfferTemplateField,
): boolean =>
  offerTemplateRuns(doc).some((run) =>
    [...run.matchAll(TOKEN)].some((match) => fieldOf(match[1]!) === field),
  );

function holdsOnlyField(node: Paragraph, field: OfferTemplateField) {
  const text = (node.content ?? [])
    .map((part) => (part.type === 'text' ? part.text : ' '))
    .join('')
    .trim();
  const name = /^\{\{([^{}]*)\}\}$/.exec(text)?.[1];
  return name !== undefined && fieldOf(name) === field;
}

function withoutBlankTerms(
  doc: RichTextDoc,
  values: OfferTemplateValues,
): RichTextDoc {
  if (values.additionalTerms.trim()) return doc;
  const kept = (node: Paragraph) => !holdsOnlyField(node, 'additionalTerms');
  return {
    type: 'doc',
    content: doc.content.flatMap((node): Block[] => {
      if (node.type === 'paragraph') return kept(node) ? [node] : [];
      if (node.type === 'heading') return [node];
      const items = node.content.flatMap((item) => {
        const content = item.content.filter(kept);
        return content.length ? [{ ...item, content }] : [];
      });
      return items.length ? [{ ...node, content: items }] : [];
    }),
  };
}

export function fillOfferTemplate(
  doc: RichTextDoc,
  values: OfferTemplateValues,
): RichTextDoc {
  return mapInline(withoutBlankTerms(doc, values), (run) => {
    const joined = run.map((node) => node.text).join('');
    const tokens = [...joined.matchAll(TOKEN)].flatMap((match) => {
      const field = fieldOf(match[1]!);
      return field
        ? [
            {
              from: match.index,
              to: match.index + match[0].length,
              value: values[field],
            },
          ]
        : [];
    });
    let start = 0;
    return run.flatMap((node) => {
      const end = start + node.text.length;
      let text = '';
      let at = start;
      for (const { from, to, value } of tokens) {
        if (to <= start || from >= end) continue;
        text += joined.slice(at, Math.max(at, from));
        if (from >= start) text += value;
        at = Math.min(to, end);
      }
      text += joined.slice(at, end);
      start = end;
      return text ? [{ ...node, text }] : [];
    });
  });
}
