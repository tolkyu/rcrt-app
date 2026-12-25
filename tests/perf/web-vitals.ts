import type { Page } from '@playwright/test';

export interface VitalsData {
  lcp: number;
  cls: number;
  interactions: number[];
  entries: { start: number; duration: number }[];
}

export async function observeVitals(page: Page) {
  await page.addInitScript(() => {
    const data = {
      lcp: 0,
      cls: 0,
      interactions: [] as number[],
      entries: [] as { start: number; duration: number }[],
    };
    Object.defineProperty(window, '__vitals', { value: data });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) data.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    let sessionStart = 0;
    let sessionEnd = 0;
    let sessionValue = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        };
        if (shift.hadRecentInput) continue;
        if (
          shift.startTime - sessionEnd > 1000 ||
          shift.startTime - sessionStart > 5000
        ) {
          sessionStart = shift.startTime;
          sessionValue = 0;
        }
        sessionEnd = shift.startTime;
        sessionValue += shift.value;
        data.cls = Math.max(data.cls, sessionValue);
      }
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (
          (entry as PerformanceEntry & { interactionId: number }).interactionId
        ) {
          data.interactions.push(entry.duration);
          data.entries.push({
            start: entry.startTime,
            duration: entry.duration,
          });
        }
      }
    }).observe({
      type: 'event',
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit & { durationThreshold: number });
  });
}

export const readVitals = (page: Page) =>
  page.evaluate(() => (window as unknown as { __vitals: VitalsData }).__vitals);

export const painted = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
