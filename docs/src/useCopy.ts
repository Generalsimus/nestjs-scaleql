import { useState } from 'react';

/** Copies a text, also one that still has to load, and says so for a moment. */
export function useCopy(getText: () => string | Promise<string>) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    // Safari only allows this during the click, so the text may come later.
    const text = Promise.resolve(getText()).then(
      (value) => new Blob([value], { type: 'text/plain' }),
    );
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/plain': text }),
    ]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return { copied, copy };
}
