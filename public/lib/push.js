/** Browser-side PWA/push helpers: feature detection and key conversion. */

export function pushSupport(win = globalThis.window) {
  if (!win?.navigator || !('serviceWorker' in win.navigator)) return { supported: false, reason: 'unsupported' };
  if (!('PushManager' in win) || !('Notification' in win)) return { supported: false, reason: 'unsupported' };
  return { supported: true, reason: null };
}

export function isIos(win = globalThis.window) {
  const navigator = win?.navigator;
  if (!navigator) return false;
  if (/iPad|iPhone|iPod/.test(navigator.userAgent ?? '')) return true;
  // iPadOS reports a desktop UA but still has touch points.
  return navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1;
}

export function isStandalone(win = globalThis.window) {
  if (!win) return false;
  if (win.matchMedia?.('(display-mode: standalone)').matches) return true;
  return win.navigator?.standalone === true;
}

/** VAPID keys are base64url; PushManager wants a Uint8Array. */
export function urlBase64ToUint8Array(win, base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = `${base64Url}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const raw = win.atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** Current device's push subscription, or null when the worker is not ready. */
export async function currentSubscription(win = globalThis.window) {
  try {
    const registration = await win.navigator.serviceWorker.getRegistration?.();
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}
