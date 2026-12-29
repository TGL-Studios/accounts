const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

const escape = (text: string): string => text.replaceAll(/[&<>"]/gu, (sign) => ESCAPES[sign] ?? sign);

const page = (body: string): string => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Sign in</title>
<style>
  body { margin: 18vh auto 0; width: min(100% - 48px, 300px); background: #141414; color: #f2f2f2; font: 17px/1.45 sans-serif }
  input, button { box-sizing: border-box; width: 100%; margin: 6px 0 14px; padding: 12px; border: 0; font: inherit }
</style>
${body}
</html>`;

/** Asks for a name instead of a real sign-in. Any name works. */
export function askForName(query: URLSearchParams): string {
  const kept = [...query].map(
    ([name, value]) => `<input type="hidden" name="${escape(name)}" value="${escape(value)}">`,
  );
  return page(`<form>
  ${kept.join('\n  ')}
  <label>Username <input name="username" pattern="\\w{3,20}" autocomplete="off" autofocus></label>
  <button>Sign in</button>
  <button name="cancel" value="1" formnovalidate>Cancel</button>
</form>`);
}

export const problem = (text: string): string => page(`<p>${escape(text)}</p>`);
