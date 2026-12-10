/** Copies a quest's saved brief to the clipboard. Rejects when it cannot be read or the browser refuses. */
export async function copyBrief(href: string): Promise<void> {
  const text = fetch(href, { credentials: 'same-origin' }).then((response) => {
    if (!response.ok) throw new Error(`Brief unavailable (${response.status})`);
    return response.text();
  });
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) return navigator.clipboard.writeText(await text);
  // Safari only allows a copy that starts inside the click, so the clipboard takes the pending text.
  await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })]);
}
