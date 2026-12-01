import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { env } from "@/lib/env";

/**
 * One Claude call for the assistant. Callers pass only data that may leave Pinta:
 * never payroll, salaries or 201 contents (enforced by the intents, which mark such answers local-only).
 * Returns null when Claude isn't configured or the call fails, so Pinta answers on its own.
 */
export async function askClaude(system: string, prompt: string): Promise<string | null> {
  const key = env().ANTHROPIC_API_KEY;
  if (!key) return null;
  const client = new Anthropic({ apiKey: key, timeout: 60_000, maxRetries: 1 });
  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      output_config: { effort: "low" },
      // If Claude declines on a safety category, the API retries on a suitable fallback model
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") return null;
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return text || null;
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.error(`assistant: Claude API ${e.status}: ${e.message}`);
    else console.error("assistant: Claude call failed", e);
    return null;
  }
}
