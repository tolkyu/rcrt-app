// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusByKey } from '@/components/positions/focus-key';

const frames: Array<() => void> = [];
const nextFrame = () => frames.shift()?.();

const mark = (key: string, visible = true, tag = 'button') => {
  const element = document.createElement(tag);
  element.setAttribute('data-focus-key', key);
  element.tabIndex = -1;
  // jsdom has no layout, so visibility is declared per element.
  element.getClientRects = () =>
    (visible ? [new DOMRect(0, 0, 10, 10)] : []) as unknown as DOMRectList;
  document.body.append(element);
  return element;
};

beforeEach(() => {
  frames.length = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) =>
    frames.push(callback),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('focusByKey [wireframe §5 focus restore]', () => {
  it('skips the hidden twin that table and cards both render and focuses the visible one', () => {
    const hidden = mark('toggle:1', false);
    const visible = mark('toggle:1');
    focusByKey('toggle:1');
    expect(document.activeElement).toBe(visible);
    expect(document.activeElement).not.toBe(hidden);
    expect(frames).toHaveLength(0);
  });

  it('retries on the next frame until a target that is still disabled becomes enabled', () => {
    const button = mark('toggle:2') as HTMLButtonElement;
    button.disabled = true;
    focusByKey('toggle:2');
    expect(document.activeElement).not.toBe(button);
    expect(frames).toHaveLength(1);
    button.disabled = false;
    nextFrame();
    expect(document.activeElement).toBe(button);
    expect(frames).toHaveLength(0);
  });

  it('keeps trying while the focused target is disabled, so a browser blur cannot lose the focus', () => {
    const button = mark('toggle:4') as HTMLButtonElement;
    button.focus();
    button.disabled = true;
    focusByKey('toggle:4');
    expect(frames).toHaveLength(1);
    button.blur();
    button.disabled = false;
    nextFrame();
    expect(document.activeElement).toBe(button);
    expect(frames).toHaveLength(0);
  });

  it('stops retrying once the user has moved to another control', () => {
    const button = mark('toggle:5') as HTMLButtonElement;
    const other = mark('other');
    button.disabled = true;
    focusByKey('toggle:5');
    other.focus();
    button.disabled = false;
    nextFrame();
    expect(document.activeElement).toBe(other);
    expect(frames).toHaveLength(0);
  });

  it('keeps retrying while focus is still inside a closing dialog', () => {
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    const inside = dialog.appendChild(document.createElement('button'));
    focusByKey('name:6');
    inside.focus();
    const row = mark('name:6', true, 'th');
    nextFrame();
    expect(document.activeElement).toBe(row);
  });

  it('retries until a target that renders later appears', () => {
    focusByKey('name:3');
    expect(frames).toHaveLength(1);
    const row = mark('name:3', true, 'th');
    nextFrame();
    expect(document.activeElement).toBe(row);
    expect(frames).toHaveLength(0);
  });

  it('gives up after sixty retries when the target never appears', () => {
    mark('toggle:other');
    focusByKey('toggle:missing');
    let retries = 0;
    while (frames.length > 0) {
      nextFrame();
      retries += 1;
    }
    expect(retries).toBe(60);
    expect(document.activeElement).toBe(document.body);
  });
});
