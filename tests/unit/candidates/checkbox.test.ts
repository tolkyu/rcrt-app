import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from '@/components/ui/checkbox';

afterEach(cleanup);

const box = () => screen.getByRole('checkbox', { name: 'Згода' });
const mount = (props: Parameters<typeof Checkbox>[0]) =>
  render(createElement(Checkbox, { 'aria-label': 'Згода', ...props }));
const state = () => [
  box().getAttribute('aria-checked'),
  box().getAttribute('data-state'),
  box().querySelector('svg') !== null,
];

describe('checkbox [PERF-04]', () => {
  it('toggles on click when uncontrolled and reports the new value', () => {
    const changed = vi.fn();
    mount({ onCheckedChange: changed });
    expect(state()).toEqual(['false', 'unchecked', false]);
    fireEvent.click(box());
    expect(state()).toEqual(['true', 'checked', true]);
    fireEvent.click(box());
    expect(changed.mock.calls).toEqual([[true], [false]]);
  });

  it('follows the checked prop when controlled', () => {
    const changed = vi.fn();
    mount({ checked: true, onCheckedChange: changed });
    fireEvent.click(box());
    expect(changed).toHaveBeenCalledWith(false);
    expect(state()).toEqual(['true', 'checked', true]);
  });

  it('is a non-submitting button that ignores Enter and never carries the field value', () => {
    mount({ value: false, name: 'consent' });
    expect(box().getAttribute('type')).toBe('button');
    expect(box().getAttribute('value')).toBeNull();
    expect(fireEvent.keyDown(box(), { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(box(), { key: ' ' })).toBe(true);
  });

  it('does nothing while disabled', () => {
    const changed = vi.fn();
    mount({ disabled: true, onCheckedChange: changed });
    fireEvent.click(box());
    expect(changed).not.toHaveBeenCalled();
  });
});
