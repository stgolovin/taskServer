/**
 * Reminder time input helpers. Native `input[type=time]` validation differs
 * across browsers (Safari blocks submit with "Invalid Format"), so the UI uses
 * a plain text field and normalises `H:MM`, `HH:MM`, `H.MM` itself.
 */
const TIME_RE = /^(\d{1,2})[:.](\d{2})$/;

/** Returns `{ ok, value }`; an empty field means "no reminder" (value null). */
export function parseReminderTime(value) {
  const text = String(value ?? '').trim();
  if (!text) return { ok: true, value: null };

  const match = TIME_RE.exec(text);
  if (!match) return { ok: false, value: null };

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return { ok: false, value: null };

  return { ok: true, value: `${String(hours).padStart(2, '0')}:${match[2]}` };
}

/** Rewrites an accepted value into canonical HH:MM once the field loses focus. */
export function normalizeReminderInput(input) {
  input.addEventListener('blur', () => {
    const parsed = parseReminderTime(input.value);
    if (parsed.ok && parsed.value) input.value = parsed.value;
  });
}
