import type { BoardStage } from '@/lib/schemas/application-board';
import { columnHeadingId } from './board-stage-meta';

const escape = (value: string) => CSS.escape(value);

export function focusBoardCard(applicationId: string, stage: BoardStage) {
  requestAnimationFrame(() => {
    const link = document.querySelector<HTMLElement>(
      `[data-board-card="${escape(applicationId)}"] [data-board-link]`,
    );
    const heading = document.getElementById(columnHeadingId(stage));
    if (link) link.focus();
    else if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  });
}
