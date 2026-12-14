import { ObjectId } from 'mongodb';

/** Accepts an ObjectId or a 24-hex string; anything else becomes null. */
export function asObjectId(value: unknown): ObjectId | null {
  if (value instanceof ObjectId) return value;
  if (typeof value === 'string' && ObjectId.isValid(value)) return new ObjectId(value);
  return null;
}
