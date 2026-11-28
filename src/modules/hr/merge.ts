/** Replace {{field}} placeholders. Unknown fields are left visible so mistakes are obvious. */
export function renderMergeFields(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : match,
  );
}

/** Field names used in a template (for the template editor's help text). */
export function mergeFieldsIn(template: string): string[] {
  return [...new Set([...template.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]!))];
}
