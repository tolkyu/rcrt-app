import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  emptySlot,
  SlotFields,
  slotErrors,
  type Slot,
} from '@/components/interviews/slot-fields';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline;
const NOW = Date.parse('2026-12-20T08:00:00Z');
const slot = (value: string): Slot => ({ ...emptySlot(), value });
const onChange = vi.fn<(slots: readonly Slot[]) => void>();

function Harness({ readOnly }: { readOnly?: boolean }) {
  const [slots, setSlots] = useState<readonly Slot[]>(() => [emptySlot()]);
  return createElement(SlotFields, {
    id: 'slots',
    slots,
    now: NOW,
    ...(readOnly === undefined ? {} : { readOnly }),
    onChange: (next) => {
      onChange(next);
      setSlots(next);
    },
  });
}

const mount = (readOnly?: boolean) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(
        Harness,
        readOnly === undefined ? {} : { readOnly },
      ),
    }),
  );
const option = (n: number) =>
  screen.getByLabelText<HTMLInputElement>(`Варіант ${n}`);
const add = () => screen.queryByRole('button', { name: copy.slots.add });
const change = (n: number, value: string) =>
  fireEvent.change(option(n), { target: { value } });

afterEach(() => {
  cleanup();
  onChange.mockReset();
});

describe('slotErrors [RESCH-01]', () => {
  it('marks empty, past and repeated slots and keeps the order', () => {
    expect(
      slotErrors(
        [
          slot('2027-01-14T11:00'),
          slot(''),
          slot('2026-12-20T10:00'),
          slot('2027-01-14T11:00'),
          slot('2027-03-28T03:30'),
        ],
        NOW,
      ),
    ).toEqual([null, 'empty', 'past', 'repeated', 'skipped']);
  });
});

describe('SlotFields [RESCH-01]', () => {
  it('adds up to three rows and moves focus to the new one', () => {
    mount();
    expect(screen.getByRole('group', { name: copy.slots.legend })).toBeTruthy();
    fireEvent.click(add()!);
    expect(document.activeElement).toBe(option(2));
    fireEvent.click(add()!);
    expect(document.activeElement).toBe(option(3));
    expect(add()).toBeNull();
  });

  it('removes rows two and three only and returns focus to the previous field', () => {
    mount();
    fireEvent.click(add()!);
    expect(
      screen.queryByRole('button', { name: 'Прибрати варіант 1' }),
    ).toBeNull();
    change(1, '2027-01-14T11:00');
    fireEvent.click(screen.getByRole('button', { name: 'Прибрати варіант 2' }));
    expect(document.activeElement).toBe(option(1));
    expect(option(1).value).toBe('2027-01-14T11:00');
    expect(screen.queryByLabelText('Варіант 2')).toBeNull();
  });

  it('shows the empty error after blur, and past and repeated at once', () => {
    mount();
    expect(screen.queryByText(copy.slots.needTime)).toBeNull();
    fireEvent.blur(option(1));
    expect(screen.getByText(copy.slots.needTime)).toBeTruthy();
    change(1, '2026-12-20T09:00');
    expect(screen.getByText(copy.error.timeInPast)).toBeTruthy();
    change(1, '2027-01-14T11:00');
    fireEvent.click(add()!);
    change(2, '2027-01-14T11:00');
    expect(screen.getByText(copy.slots.repeated)).toBeTruthy();
    expect(option(2).getAttribute('aria-invalid')).toBe('true');
  });

  it('does not add or remove while read only', () => {
    mount(true);
    fireEvent.click(add()!);
    expect(onChange).not.toHaveBeenCalled();
  });
});
