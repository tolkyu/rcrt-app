import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  RowActionsMenu,
  type RowAction,
} from '@/components/ui/row-actions-menu';
import { RowActionsSheet } from '@/components/ui/row-actions-sheet';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const LABEL = 'Ще дії';
const actions: readonly RowAction[] = [
  { id: 'move-back', label: 'Повернути', onSelect: () => undefined },
];
const menu = (items: readonly RowAction[]) =>
  createElement(RowActionsMenu, { label: LABEL, actions: items });
const sheet = (items: readonly RowAction[]) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    messages,
    children: createElement(RowActionsSheet, {
      label: LABEL,
      title: LABEL,
      actions: items,
    }),
  });

afterEach(cleanup);

describe('row menu whose actions come and go [ADR-007]', () => {
  it('stays closed when its actions return after a selection', async () => {
    const view = render(menu(actions));
    fireEvent.pointerDown(screen.getByRole('button', { name: LABEL }), {
      button: 0,
    });
    fireEvent.click(await screen.findByRole('menuitem'));

    view.rerender(menu([]));
    view.rerender(menu(actions));

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes an open menu for good when its actions disappear', async () => {
    const view = render(menu(actions));
    fireEvent.pointerDown(screen.getByRole('button', { name: LABEL }), {
      button: 0,
    });
    await screen.findByRole('menu');

    view.rerender(menu([]));
    view.rerender(menu(actions));

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps the phone sheet closed when its actions return', async () => {
    const view = render(sheet(actions));
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    await screen.findByRole('dialog');

    view.rerender(sheet([]));
    view.rerender(sheet(actions));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
