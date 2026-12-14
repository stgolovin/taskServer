import type { ObjectId } from 'mongodb';
import type { Principal, UserRecord } from './types.ts';

/**
 * Authorization for admin capabilities. Day/series ownership is enforced by
 * the day service itself (every instance carries userId); this module only
 * answers "may this principal use the admin surface".
 *
 * Principals:
 *   { type: 'service' }                       — trusted x-api-key
 *   { type: 'user', id, role: 'user'|'admin' } — browser session
 */

export type AdminAction =
  'admin.users.list' | 'admin.users.read' | 'admin.users.create' | 'admin.users.updateStatus' | 'admin.days.read';

const ADMIN_ACTIONS = new Set<string>([
  'admin.users.list',
  'admin.users.read',
  'admin.users.create',
  'admin.users.updateStatus',
  'admin.days.read',
]);

export function can(
  principal: Principal | undefined | null,
  action: AdminAction,
  resource?: { userId: ObjectId | UserRecord['_id'] },
): boolean {
  if (!principal) return false;

  if (principal.type === 'service') {
    return ADMIN_ACTIONS.has(action);
  }

  if (principal.type !== 'user') return false;
  if (principal.role !== 'admin') return false;
  if (!ADMIN_ACTIONS.has(action)) return false;

  if (action === 'admin.users.updateStatus' && resource && String(resource.userId) === String(principal.id)) {
    return false;
  }

  return true;
}
