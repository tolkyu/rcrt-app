'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { ATTACHMENT_TYPES } from '@/lib/file-content';
import { DATE_TIME } from '@/lib/format';

const KINDS = ['pdf', 'doc', 'docx', 'png', 'jpg'] as const;

export function useFileMeta() {
  const t = useTranslations('candidates.cv');
  const format = useFormatter();
  return (file: { mime: string; size: number; createdAt: string }) => {
    const kind =
      KINDS.find((item) => ATTACHMENT_TYPES[item].mime === file.mime) ??
      'other';
    const size =
      file.size < 1024 * 1024
        ? t('size.kb', {
            value: format.number(Math.max(1, Math.round(file.size / 1024))),
          })
        : t('size.mb', {
            value: format.number(file.size / (1024 * 1024), {
              maximumFractionDigits: 1,
            }),
          });
    return [
      t(`kinds.${kind}`),
      size,
      format.dateTime(new Date(file.createdAt), DATE_TIME),
    ].join(' · ');
  };
}
