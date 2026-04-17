/**
 * Encode conversation id for use as a single path segment (Windows-safe).
 */
export function conversationFileSegment(conversationId: string): string {
  return encodeURIComponent(conversationId).replace(/%/g, '_');
}
