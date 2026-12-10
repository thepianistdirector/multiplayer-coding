/**
 * Copies a quest's saved brief. Resolves to null once it is on the clipboard, or to the text when the browser
 * refuses, so the page can offer it for copying by hand. Rejects when the brief cannot be read.
 */
export async function copyBrief(href: string): Promise<string | null> {
  const text = fetch(href, { credentials: 'same-origin' }).then((response) => {
    if (!response.ok) throw new Error(`Brief unavailable (${response.status})`);
    return response.text();
  });
  try {
    // Safari only allows a copy that starts inside the click, so the clipboard takes the pending text.
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) await navigator.clipboard.writeText(await text);
    else await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) })]);
    return null;
  } catch {
    return text;
  }
}
