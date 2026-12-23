import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  RowActionsMenu,
  type RowAction,
} from '@/components/ui/row-actions-menu';

const LABEL = 'Ще дії';
const actions: readonly RowAction[] = [
  { id: 'move-back', label: 'Повернути', onSelect: () => undefined },
];
const menu = (items: readonly RowAction[]) =>
  createElement(RowActionsMenu, { label: LABEL, actions: items });

afterEach(cleanup);

describe('row menu whose actions come and go [ADR-007]', () => {
  it.fails(
    'stays closed when its actions return after a live update',
    async () => {
      const view = render(menu(actions));
      fireEvent.pointerDown(screen.getByRole('button', { name: LABEL }), {
        button: 0,
      });
      fireEvent.click(await screen.findByRole('menuitem'));

      view.rerender(menu([]));
      view.rerender(menu(actions));

      expect(screen.queryByRole('menu')).toBeNull();
    },
  );
});
