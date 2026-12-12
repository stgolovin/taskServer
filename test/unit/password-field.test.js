import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { enhancePasswordFields } from '../../public/lib/password-field.js';

function setup(body) {
  return new JSDOM(`<body>${body}</body>`).window.document;
}

describe('password field toggle', () => {
  it('wraps a password input and toggles its visibility', () => {
    const doc = setup('<form><input id="password" type="password" value="секрет" /></form>');
    enhancePasswordFields(doc);

    const input = doc.getElementById('password');
    assert.equal(input.type, 'password');
    const field = input.closest('.password-field');
    assert.ok(field, 'input must be wrapped');
    assert.equal(field.parentElement.tagName, 'FORM');

    const toggle = field.querySelector('.password-toggle');
    assert.ok(toggle, 'toggle button must exist');
    assert.equal(toggle.type, 'button');
    assert.equal(toggle.getAttribute('aria-label'), 'Показать пароль');
    assert.equal(toggle.title, 'Показать пароль');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(toggle.getAttribute('aria-controls'), 'password');

    const icon = toggle.querySelector('svg');
    assert.ok(icon, 'eye icon must exist');
    assert.equal(icon.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.ok(icon.querySelectorAll('path, circle').length >= 2);

    toggle.click();
    assert.equal(input.type, 'text');
    assert.equal(input.value, 'секрет');
    assert.equal(toggle.getAttribute('aria-label'), 'Скрыть пароль');
    assert.equal(toggle.getAttribute('aria-pressed'), 'true');

    toggle.click();
    assert.equal(input.type, 'password');
    assert.equal(toggle.getAttribute('aria-label'), 'Показать пароль');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  });

  it('is idempotent', () => {
    const doc = setup('<form><input type="password" /></form>');
    enhancePasswordFields(doc);
    enhancePasswordFields(doc);

    assert.equal(doc.querySelectorAll('.password-field').length, 1);
    assert.equal(doc.querySelectorAll('.password-toggle').length, 1);
  });

  it('re-hides the password when its form resets', () => {
    const doc = setup('<form id="password-form"><input id="password" type="password" /></form>');
    enhancePasswordFields(doc);

    const input = doc.getElementById('password');
    const toggle = doc.querySelector('.password-toggle');
    toggle.click();
    assert.equal(input.type, 'text');

    doc.getElementById('password-form').reset();
    assert.equal(input.type, 'password');
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(toggle.getAttribute('aria-label'), 'Показать пароль');
  });

  it('leaves text inputs alone and skips aria-controls without an id', () => {
    const doc = setup('<form><input type="text" id="name" /><input type="password" /></form>');
    enhancePasswordFields(doc);

    assert.equal(doc.getElementById('name').closest('.password-field'), null);
    const toggle = doc.querySelector('.password-toggle');
    assert.equal(toggle.getAttribute('aria-controls'), null);
  });

  it('handles a password input that is not inside a form', () => {
    const doc = setup('<input type="password" />');
    enhancePasswordFields(doc);

    const toggle = doc.querySelector('.password-toggle');
    assert.ok(toggle);
    toggle.click();
    assert.equal(doc.querySelector('input').type, 'text');
  });
});
