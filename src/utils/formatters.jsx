const URL_REGEX = /https?:\/\/[^\s<>"']+/gi;

export function linkify(text) {
  if (typeof text !== 'string' || !text) return text;

  const parts = [];
  let cursor = 0;

  for (const match of text.matchAll(URL_REGEX)) {
    let url = match[0];
    let trailing = '';

    while (/[.,!?;:]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    while (url.endsWith(')') && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) {
      trailing = ')' + trailing;
      url = url.slice(0, -1);
    }

    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) continue;
    } catch {
      continue;
    }

    let before = text.slice(cursor, match.index);
    if (trailing.startsWith(')') && /\(\s*(?:source:\s*)?$/i.test(before)) {
      before = before.replace(/\(\s*(?:source:\s*)?$/i, '');
      trailing = trailing.slice(1);
    } else {
      before = before.replace(/source:\s*$/i, '');
    }

    parts.push(before);
    parts.push(
      <a
        key={match.index}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-brand-600 underline hover:text-brand-700"
        title={url}
      >
        [Source]
      </a>
    );
    parts.push(trailing);
    cursor = match.index + match[0].length;
  }

  if (parts.length === 0) return text;
  parts.push(text.slice(cursor));
  return parts;
}
