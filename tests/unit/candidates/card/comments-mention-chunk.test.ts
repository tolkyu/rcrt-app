import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  copy,
  field,
  mount,
  posts,
  send,
  setupComments,
  typeAt,
} from './comments-harness';

const chunk = vi.hoisted(() => ({ attempts: 0 }));
vi.mock('@/components/candidates/candidate-mention-list', () => {
  chunk.attempts += 1;
  throw new Error('chunk');
});

setupComments();

describe('the mention chunk [CAND-04]', () => {
  it('keeps the text and sends it when the chunk cannot load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mount();
    await typeAt('Текст @Ва');
    expect(await screen.findByText(copy.mentionLoadError)).toBeTruthy();
    const retry = screen.getByRole('button', { name: copy.retry });
    fireEvent.keyDown(await field(), { key: 'Tab' });
    expect(document.activeElement).toBe(retry);
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByText(copy.mentionLoadError)).toBeTruthy(),
    );
    expect((await field()).value).toBe('Текст @Ва');
    send();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(chunk.attempts).toBeGreaterThan(0);
  });
});
