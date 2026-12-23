import type { BoardStage } from '@/lib/schemas/application-board';
import { columnHeadingId } from './board-stage-meta';

const escape = (value: string) => CSS.escape(value);
const FOCUS_FRAMES = 10;

const visible = (element: HTMLElement) =>
  typeof element.checkVisibility !== 'function' || element.checkVisibility();

export function focusBoardCard(
  applicationId: string,
  stage: BoardStage,
  frames = FOCUS_FRAMES,
) {
  requestAnimationFrame(() => {
    const link = document.querySelector<HTMLElement>(
      `[data-board-card="${escape(applicationId)}"] [data-board-link]`,
    );
    const heading = document.getElementById(columnHeadingId(stage));
    const target = link ?? heading;
    if (!target || !visible(target)) {
      if (frames > 1) focusBoardCard(applicationId, stage, frames - 1);
      return;
    }
    if (target === heading) target.tabIndex = -1;
    target.focus();
  });
}
