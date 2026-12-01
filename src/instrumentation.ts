import type { Instrumentation } from "next";

/** Boot: load integration secrets IT stored in Pinta (env vars still win). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { loadStoredSecrets } = await import("./lib/boot/node");
    await loadStoredSecrets();
  }
}

/** Every server error goes to the IT health page's error log (PII redacted). */
export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logServerError } = await import("./lib/boot/node");
  const e = err as Error & { digest?: string };
  await logServerError(e?.message ?? String(err), e?.stack, request.path, e?.digest ?? request.headers["x-request-id"]?.toString());
};
