import 'server-only';
import { join } from 'node:path';
import {
  Document,
  Font,
  Image,
  Link,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from '@react-pdf/renderer';
import {
  fillOfferTemplate,
  hasTooManyOfferFields,
  offerTemplateRuns,
  unknownOfferTokens,
  type OfferTemplateValues,
} from '@/lib/offer-template';
import type { RichTextDoc } from '@/lib/schemas/rich-text';

const FAMILY = 'NotoSans';
const fontFile = (style: string) =>
  join(process.cwd(), 'server/integrations/pdf/fonts', `NotoSans-${style}.ttf`);

Font.register({
  family: FAMILY,
  fonts: [
    { src: fontFile('Regular') },
    { src: fontFile('Bold'), fontWeight: 'bold' },
    { src: fontFile('Italic'), fontStyle: 'italic' },
    { src: fontFile('BoldItalic'), fontWeight: 'bold', fontStyle: 'italic' },
  ],
});

const VARIANTS = [
  { fontWeight: 'normal', fontStyle: 'normal' },
  { fontWeight: 'bold', fontStyle: 'normal' },
  { fontWeight: 'normal', fontStyle: 'italic' },
  { fontWeight: 'bold', fontStyle: 'italic' },
] as const;

async function loadFont(variant: (typeof VARIANTS)[number]) {
  const descriptor = { fontFamily: FAMILY, ...variant };
  await Font.load(descriptor);
  const { data } = Font.getFont(descriptor)!;
  if (!data) throw new Error('Offer letter font is not loaded');
  return data;
}

export async function findUnprintableCharacters(
  values: readonly string[],
): Promise<string[]> {
  const fonts = await Promise.all(VARIANTS.map(loadFont));
  return [...new Set(values.join(''))].filter(
    (char) =>
      char !== '\n' &&
      fonts.some((font) => !font.hasGlyphForCodePoint(char.codePointAt(0)!)),
  );
}

const LONGEST_UNBROKEN = 40;
Font.registerHyphenationCallback((word) =>
  word.length > LONGEST_UNBROKEN
    ? Array.from(word).flatMap((char) => [char, ''])
    : [word],
);

const styles = StyleSheet.create({
  page: {
    paddingTop: 56,
    paddingBottom: 56,
    paddingHorizontal: 64,
    fontFamily: FAMILY,
    fontSize: 11,
    lineHeight: 1.45,
  },
  logo: {
    maxWidth: 160,
    maxHeight: 48,
    marginBottom: 24,
    objectFit: 'contain',
  },
  paragraph: { marginBottom: 8, minHeight: 11 },
  heading1: { fontSize: 16, fontWeight: 'bold', marginBottom: 10 },
  heading2: { fontSize: 13, fontWeight: 'bold', marginBottom: 8 },
  heading3: { fontSize: 11, fontWeight: 'bold', marginBottom: 8 },
  item: { flexDirection: 'row' },
  marker: { width: 24 },
  itemBody: { flex: 1 },
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
  signature: { marginTop: 32 },
  watermark: {
    position: 'absolute',
    top: 360,
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 72,
    color: '#94A3B8',
    opacity: 0.3,
    transform: 'rotate(-35deg)',
  },
});

type Block = RichTextDoc['content'][number];
type Paragraph = Extract<Block, { type: 'paragraph' }>;
type Inline = NonNullable<Paragraph['content']>[number];

function inline(node: Inline, key: number) {
  if (node.type === 'hardBreak') return '\n';
  const marks = node.marks ?? [];
  const style = marks.flatMap((mark) =>
    mark.type === 'link' ? [] : [styles[mark.type]],
  );
  const link = marks.find((mark) => mark.type === 'link');
  const content = (
    <Text key={key} style={style}>
      {node.text}
    </Text>
  );
  return link ? (
    <Link key={key} src={link.attrs.href}>
      {content}
    </Link>
  ) : (
    content
  );
}

function block(node: Block, key: number) {
  switch (node.type) {
    case 'paragraph':
      return (
        <Text key={key} style={styles.paragraph}>
          {node.content?.map(inline)}
        </Text>
      );
    case 'heading':
      return (
        <Text
          key={key}
          style={styles[`heading${node.attrs.level as 1 | 2 | 3}`]}
          minPresenceAhead={40}
        >
          {node.content?.map(inline)}
        </Text>
      );
    case 'bulletList':
    case 'orderedList':
      return (
        <View key={key}>
          {node.content.map((item, index) => (
            <View key={index} style={styles.item}>
              <Text style={styles.marker}>
                {node.type === 'bulletList'
                  ? '•'
                  : `${(node.attrs?.start ?? 1) + index}.`}
              </Text>
              <View style={styles.itemBody}>{item.content.map(block)}</View>
            </View>
          ))}
        </View>
      );
  }
}

export class UnknownOfferTokenError extends Error {
  constructor(readonly tokens: readonly string[]) {
    super('Offer template has unknown tokens');
    this.name = 'UnknownOfferTokenError';
  }
}

export class TooManyOfferFieldsError extends Error {
  constructor() {
    super('Offer template has too many fields');
    this.name = 'TooManyOfferFieldsError';
  }
}

export class UnprintableOfferCharacterError extends Error {
  constructor(readonly characters: readonly string[]) {
    super('Offer letter has characters the font cannot print');
    this.name = 'UnprintableOfferCharacterError';
  }
}

export interface OfferLetterInput {
  readonly template: RichTextDoc;
  readonly values: OfferTemplateValues;
  readonly signerTitle: string;
  readonly logoPng?: Buffer;
  readonly watermark?: string;
}

export async function renderOfferLetter({
  template,
  values,
  signerTitle,
  logoPng,
  watermark,
}: OfferLetterInput): Promise<Buffer> {
  const unknown = unknownOfferTokens(template);
  if (unknown.length) throw new UnknownOfferTokenError(unknown);
  if (hasTooManyOfferFields(template)) throw new TooManyOfferFieldsError();
  const unprintable = await findUnprintableCharacters([
    ...offerTemplateRuns(template),
    ...Object.values(values),
    signerTitle,
    watermark ?? '',
  ]);
  if (unprintable.length) throw new UnprintableOfferCharacterError(unprintable);
  return renderToBuffer(
    <Document language="uk">
      <Page size="A4" style={styles.page}>
        {logoPng ? (
          <Image style={styles.logo} src={{ data: logoPng, format: 'png' }} />
        ) : null}
        {fillOfferTemplate(template, values).content.map(block)}
        <View style={styles.signature} wrap={false}>
          {signerTitle ? <Text>{signerTitle}</Text> : null}
          <Text>{values.signerName}</Text>
        </View>
        {watermark ? (
          <Text style={styles.watermark} fixed>
            {watermark}
          </Text>
        ) : null}
      </Page>
    </Document>,
  );
}
