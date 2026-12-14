/**
 * Mongo write-error classification. Bulk upserts race with themselves, so a
 * duplicate-key error is the expected outcome, not a failure.
 */
export function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const candidate = error as { code?: number; writeErrors?: { code?: number }[] };
  if (candidate.code === 11000) return true;

  const writeErrors = candidate.writeErrors ?? [];
  return writeErrors.length > 0 && writeErrors.every((item) => item.code === 11000);
}
