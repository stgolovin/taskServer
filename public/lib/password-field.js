import { el } from './dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SHOW_LABEL = 'Показать пароль';
const HIDE_LABEL = 'Скрыть пароль';

function svgEl(doc, tag, attrs) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function eyeIcon(doc, visible) {
  const svg = svgEl(doc, 'svg', {
    viewBox: '0 0 18 18',
    width: '18',
    height: '18',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  svg.append(
    svgEl(doc, 'path', {
      d: 'M1.8 9c2-3.2 4.4-4.7 7.2-4.7S14.2 5.8 16.2 9c-2 3.2-4.4 4.7-7.2 4.7S3.8 12.2 1.8 9Z',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.1',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
    svgEl(doc, 'circle', {
      cx: '9',
      cy: '9',
      r: '2.2',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.1',
    }),
  );
  if (visible) {
    svg.append(
      svgEl(doc, 'path', {
        d: 'M3.2 3.2l11.6 11.6',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.1',
        'stroke-linecap': 'round',
      }),
    );
  }
  return svg;
}

function setVisible(input, toggle, visible) {
  input.type = visible ? 'text' : 'password';
  const label = visible ? HIDE_LABEL : SHOW_LABEL;
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
  toggle.setAttribute('aria-pressed', String(visible));
  toggle.replaceChildren(eyeIcon(toggle.ownerDocument, visible));
}

/**
 * Wraps every plain password input inside `root` in a `.password-field`
 * container with an eye toggle. Idempotent: already-wrapped fields are skipped.
 */
export function enhancePasswordFields(root) {
  for (const input of root.querySelectorAll('input[type="password"]')) {
    if (input.dataset.passwordToggle === 'on') continue;
    input.dataset.passwordToggle = 'on';

    const doc = input.ownerDocument;
    const toggle = el(doc, 'button', {
      type: 'button',
      class: 'password-toggle',
      'aria-label': SHOW_LABEL,
      title: SHOW_LABEL,
      'aria-pressed': 'false',
    });
    toggle.append(eyeIcon(doc, false));
    if (input.id) toggle.setAttribute('aria-controls', input.id);

    const field = el(doc, 'div', { class: 'password-field' });
    input.before(field);
    field.append(input, toggle);

    toggle.addEventListener('click', () => setVisible(input, toggle, input.type === 'password'));
    if (input.form) input.form.addEventListener('reset', () => setVisible(input, toggle, false));
  }
}
