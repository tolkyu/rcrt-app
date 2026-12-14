export function salaryRange<Amount extends string | number>(
  { min, max }: { min: Amount | null; max: Amount | null },
  words: {
    format: (amount: Amount) => string;
    range: (values: { min: string; max: string }) => string;
    from: (values: { amount: string }) => string;
    to: (values: { amount: string }) => string;
  },
): string | null {
  const { format } = words;
  if (min !== null && max !== null)
    return String(min) === String(max)
      ? format(min)
      : words.range({ min: format(min), max: format(max) });
  if (min !== null) return words.from({ amount: format(min) });
  if (max !== null) return words.to({ amount: format(max) });
  return null;
}
