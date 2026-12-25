import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import {
  RowActionsMenu,
  type RowAction,
} from '@/components/ui/row-actions-menu';
import { splitMentions } from '@/lib/comment-view';
import type { CommentDto } from '@/lib/schemas/comment';

interface ItemProps {
  id: string;
  author: string;
  authorRole: CommentDto['author']['role'];
  inactive: boolean;
  at: string;
  edited: boolean;
  body: string | null;
  mentions: Readonly<CommentDto['mentions']>;
  pending?: boolean;
  actions?: readonly RowAction[];
  editor?: ReactNode;
  notice?: string | undefined;
}

export function CommentItem({
  id,
  author,
  authorRole,
  inactive,
  at,
  edited,
  body,
  mentions,
  pending = false,
  actions = [],
  editor,
  notice,
}: ItemProps) {
  const t = useTranslations('candidates.comments');
  const common = useTranslations('common');
  const meta = [
    t('time', { at: new Date(at) }),
    ...(edited ? [t('edited')] : []),
  ].join(' · ');
  return (
    <li
      data-comment={id}
      tabIndex={-1}
      aria-busy={pending || undefined}
      className="focus-visible:ring-ring flex min-w-0 gap-3 rounded-md py-2 focus-visible:ring-2 focus-visible:outline-none"
    >
      <Avatar name={author} />
      <div className="min-w-0 flex-1">
        <div className={actions.length ? 'relative pr-12' : 'relative'}>
          <p className="text-sm [overflow-wrap:anywhere]">
            <span className="text-foreground font-semibold">{author}</span>
            <span className="text-muted-foreground">
              {authorRole && ` · ${common(`roles.${authorRole}`)}`}
              {inactive && ` · ${common('inactive')}`}
            </span>
          </p>
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <time dateTime={at}>{meta}</time>
            {pending && (
              <>
                <LoaderCircle
                  aria-hidden="true"
                  className="size-3.5 animate-[spin_600ms_linear_infinite]"
                />
                <span role="status" className="sr-only">
                  {t('sending')}
                </span>
              </>
            )}
          </p>
          {actions.length > 0 && (
            <div className="absolute -top-1 right-0">
              <RowActionsMenu label={t('menu')} actions={actions} />
            </div>
          )}
        </div>
        {editor ? (
          editor
        ) : body === null ? (
          <p className="text-muted-foreground mt-1 text-sm">{t('deleted')}</p>
        ) : (
          <p className="text-foreground mt-1 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
            {splitMentions(body, mentions).map((part, index) =>
              part.mention ? (
                <span key={index} className="font-medium">
                  {part.text}
                </span>
              ) : (
                part.text
              ),
            )}
          </p>
        )}
        {notice && (
          <p role="alert" className="text-error-text mt-1 text-sm">
            {notice}
          </p>
        )}
      </div>
    </li>
  );
}
