export type VdiBrandTextPart =
  | { type: "text"; value: string }
  | { type: "brand"; method: string; separator: string; acronym: string };

/** Splits visible brand mentions without changing their original text or spacing. */
export function splitVdiBrandText(value: string): VdiBrandTextPart[] {
  const parts: VdiBrandTextPart[] = [];
  const pattern = /\b(m[eé]todo)(\s+)(vdi)\b/gi;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value)) !== null) {
    const start = match.index;
    if (start > cursor) parts.push({ type: "text", value: value.slice(cursor, start) });
    parts.push({ type: "brand", method: match[1], separator: match[2], acronym: match[3] });
    cursor = start + match[0].length;
  }

  if (cursor < value.length || parts.length === 0) {
    parts.push({ type: "text", value: value.slice(cursor) });
  }
  return parts;
}
