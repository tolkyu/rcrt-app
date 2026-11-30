// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RichTextEditorRuntime from '@/components/rich-text/rich-text-editor-runtime';
import type { RichTextAvailability } from '@/components/rich-text/rich-text-editor';
import messages from '@/messages/uk.json';
import pkg from '@/package.json';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Range.prototype.getClientRects = () =>
    Object.assign([], { item: () => null });
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the editor availability signal on the real Tiptap editor (D117)', () => {
  it('pins every Tiptap package to an exact version, so the content flag cannot move unseen', () => {
    const versions = Object.entries(pkg.dependencies).filter(([name]) =>
      name.startsWith('@tiptap/'),
    );
    expect(versions.length).toBeGreaterThan(0);
    for (const [, version] of versions)
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('reaches available only after the real EditorContent connects the live editor, and goes back to loading on unmount', async () => {
    const seen: RichTextAvailability[] = [];
    const view = render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(RichTextEditorRuntime, {
          id: 'doc',
          initialDocument: null,
          resetKey: 'a',
          disabled: false,
          fieldLabel: 'Опис',
          onChange: () => {},
          onReadyChange: () => {},
          onAvailabilityChange: (status) => seen.push(status),
        }),
      }),
    );
    await waitFor(() => expect(seen.at(-1)).toBe('available'));
    expect(view.container.querySelector('[role="textbox"]')).not.toBeNull();
    await act(async () => view.unmount());
    expect(seen.at(-1)).toBe('loading');
  });
});
