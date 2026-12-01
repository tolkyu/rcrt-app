/** The one field look (errata §6): 8 px radius, 16 px text below md and on touch, 40 px high, 44 px on coarse pointers. */
export const fieldClass =
  'border-input bg-surface text-foreground placeholder:text-muted-foreground disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-error w-full min-w-0 rounded-md border px-3 text-base transition-colors duration-120 disabled:cursor-not-allowed aria-invalid:transition-none md:pointer-fine:text-sm';

export const fieldHeightClass = 'h-10 pointer-coarse:h-11';
