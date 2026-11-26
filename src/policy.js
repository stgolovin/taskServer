/**
 * Authorization for admin capabilities. Day/series ownership is enforced by
 * the day service itself (every instance carries userId); this module only
 * answers "may this principal use the admin surface".
 *
 * Principals:
 *   { type: 'service' }                       — trusted x-api-key
 *   { type: 'user', id, role: 'user'|'admin' } — browser session
 */

const ADMIN_ACTIONS = new Set([
  'admin.users.list',
  'admin.users.read',
  'admin.users.create',
  'admin.users.updateStatus',
  'admin.days.read',
]);

export function can(principal, action, resource) {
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
