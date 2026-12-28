const URL_LIFETIME_MS = 60_000;

export async function openPdfTab(
  resolve: () => Promise<Blob | string>,
  fileName: string,
): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const source = await resolve();
    const url =
      typeof source === 'string' ? source : URL.createObjectURL(source);
    if (tab) tab.location.replace(url);
    else {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      if (typeof source === 'string') link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    }
    if (typeof source !== 'string')
      window.setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
  } catch (error) {
    tab?.close();
    throw error;
  }
}
