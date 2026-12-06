/**
 * Helpers for model output. Local models often include reasoning/channel
 * markers or markdown fences even when asked for plain text/JSON.
 */
export function sanitizeModelOutput(text: string): string {
  return text
    .replace(/<\/?think>/gi, '')
    .replace(/<\|[^>]*\|>/g, '')
    .trim();
}

/** Extract the first JSON object from a model response. */
export function extractJsonObject(text: string): string | null {
  const cleaned = sanitizeModelOutput(text)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}
