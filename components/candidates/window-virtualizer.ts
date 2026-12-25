import {
  observeWindowOffset,
  observeWindowRect,
  Virtualizer,
  windowScroll,
  type VirtualizerOptions,
} from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';

export { defaultRangeExtractor, measureElement } from '@tanstack/react-virtual';

export type WindowVirtualizerOptions = Pick<
  VirtualizerOptions<Window, HTMLElement>,
  | 'count'
  | 'estimateSize'
  | 'getItemKey'
  | 'overscan'
  | 'scrollMargin'
  | 'rangeExtractor'
  | 'measureElement'
>;

export function createWindowVirtualizer(
  initial: WindowVirtualizerOptions,
  rerender: () => void,
) {
  let measuring = false;
  const resolve = (
    options: WindowVirtualizerOptions,
  ): VirtualizerOptions<Window, HTMLElement> => ({
    getScrollElement: () => window,
    observeElementRect: observeWindowRect,
    observeElementOffset: observeWindowOffset,
    scrollToFn: windowScroll,
    initialOffset: () => window.scrollY,
    ...options,
    onChange: (_, sync) => {
      if (sync && !measuring) flushSync(rerender);
      else rerender();
    },
  });
  const instance = new Virtualizer(resolve(initial));
  const measure = instance.measureElement;
  instance.measureElement = (node) => {
    measuring = true;
    try {
      measure(node);
    } finally {
      measuring = false;
    }
  };
  return {
    instance,
    update: (options: WindowVirtualizerOptions) =>
      instance.setOptions(resolve(options)),
  };
}
