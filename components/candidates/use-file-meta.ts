'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { ATTACHMENT_TYPES } from '@/lib/file-content';
import { DATE_TIME } from '@/lib/format';

const KINDS = ['pdf', 'doc', 'docx', 'png', 'jpg'] as const;

export function useFileSize() {
  const t = useTranslations('candidates.cv');
  const format = useFormatter();
  return (bytes: number) =>
    bytes < 1024 * 1024
      ? t('size.kb', {
          value: format.number(Math.max(1, Math.round(bytes / 1024))),
        })
      : t('size.mb', {
          value: format.number(bytes / (1024 * 1024), {
            maximumFractionDigits: 1,
          }),
        });
}

export function useFileMeta() {
  const t = useTranslations('candidates.cv');
  const format = useFormatter();
  const size = useFileSize();
  return (file: { mime: string; size: number; createdAt: string }) => {
    const kind =
      KINDS.find((item) => ATTACHMENT_TYPES[item].mime === file.mime) ??
      'other';
    return [
      t(`kinds.${kind}`),
      size(file.size),
      format.dateTime(new Date(file.createdAt), DATE_TIME),
    ].join(' · ');
  };
}
