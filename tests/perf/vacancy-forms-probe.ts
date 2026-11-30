import { z } from 'zod';

const duration = z.number().finite().nonnegative();
export const vitalsSchema = z.object({
  lcp: duration.nullable(),
  cls: duration,
  editorReady: duration.nullable(),
  firstTypedPaint: duration.nullable(),
  eventCount: z.number().int().nonnegative(),
  labEventMax: duration.nullable(),
});

type Pending = {
  selector: string;
  expected: string;
  hidden: boolean;
  event: 'keydown' | 'click';
  start: number | null;
  duration: number | null;
};
type Probe = z.infer<typeof vitalsSchema> & { pending: Pending | null };
declare global {
  interface Window {
    __vacancyFormsPerf: Probe;
  }
}

/** Runs before navigation; none of the observed DOM content leaves the browser. */
export function installVacancyFormsProbe() {
  const data: Probe = {
    lcp: null,
    cls: 0,
    editorReady: null,
    firstTypedPaint: null,
    eventCount: 0,
    labEventMax: null,
    pending: null,
  };
  window.__vacancyFormsPerf = data;
  const eventOptions: PerformanceObserverInit & { durationThreshold: number } =
    {
      type: 'event',
      buffered: true,
      durationThreshold: 16,
    };
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) data.lcp = entry.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  let sessionStart = 0;
  let sessionEnd = 0;
  let sessionValue = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!('hadRecentInput' in entry) || entry.hadRecentInput) continue;
      if (!('value' in entry) || typeof entry.value !== 'number') continue;
      if (
        entry.startTime - sessionEnd > 1000 ||
        entry.startTime - sessionStart > 5000
      ) {
        sessionStart = entry.startTime;
        sessionValue = 0;
      }
      sessionEnd = entry.startTime;
      sessionValue += entry.value;
      data.cls = Math.max(data.cls, sessionValue);
    }
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!('interactionId' in entry) || !entry.interactionId) continue;
      data.eventCount += 1;
      data.labEventMax = Math.max(data.labEventMax ?? 0, entry.duration);
    }
  }).observe(eventOptions);

  const ready = () => {
    const inputs = [
      'vacancy-form-title',
      'vacancy-form-location',
      'vacancy-form-salary-min',
      'vacancy-form-salary-max',
    ];
    const selects = [
      'vacancy-form-seniority',
      'vacancy-form-work-format',
      'vacancy-form-employment-type',
    ];
    const editors = [
      'vacancy-content-description',
      'vacancy-content-requirements',
    ];
    if (data.editorReady !== null) return;
    if (
      !inputs.every((id) => {
        const input = document.getElementById(id);
        return input instanceof HTMLInputElement && !input.disabled;
      })
    )
      return;
    if (
      !selects.every((id) => {
        const control = document.getElementById(id);
        return (
          control instanceof HTMLButtonElement &&
          !control.disabled &&
          control.getAttribute('aria-disabled') !== 'true'
        );
      })
    )
      return;
    if (
      !editors.every(
        (id) =>
          document.getElementById(id)?.getAttribute('contenteditable') ===
          'true',
      )
    )
      return;
    data.editorReady = performance.now();
  };
  const correct = (pending: Pending) => {
    const element = document.querySelector(pending.selector);
    if (!(element instanceof HTMLElement)) return false;
    if (pending.hidden)
      return (
        element.getClientRects().length === 0 &&
        element
          .closest('[data-slot="form-field"]')
          ?.textContent?.includes(pending.expected) === true
      );
    const rect = element.getBoundingClientRect();
    return (
      element.textContent === pending.expected &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.top < innerHeight
    );
  };
  let painting = false;
  const changed = () => {
    ready();
    const pending = data.pending;
    if (
      !pending ||
      pending.start === null ||
      pending.duration !== null ||
      painting ||
      !correct(pending)
    )
      return;
    painting = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (
          data.pending === pending &&
          pending.start !== null &&
          correct(pending)
        ) {
          pending.duration = performance.now() - pending.start;
          if (pending.event === 'keydown' && data.firstTypedPaint === null)
            data.firstTypedPaint = performance.now();
        }
        painting = false;
      }),
    );
  };
  new MutationObserver(changed).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  for (const type of ['keydown', 'click']) {
    document.addEventListener(
      type,
      (event) => {
        const pending = data.pending;
        if (
          event.isTrusted &&
          pending?.event === type &&
          pending.start === null
        )
          pending.start = performance.now();
      },
      true,
    );
  }
}
