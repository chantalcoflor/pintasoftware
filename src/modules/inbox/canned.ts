/** {{name}}, {{firstName}}, {{reference}} → values; unknown variables are left visible. Browser-safe. */
export function fillCanned(body: string, vars: Record<string, string | null | undefined>) {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => vars[k] ?? m);
}
