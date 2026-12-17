import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { timezoneChoices } from '../../public/lib/timezones.js';

describe('timezone choices', () => {
  it('always offers UTC and selects it by default', () => {
    const { zones, selected } = timezoneChoices();
    assert.equal(selected, 'UTC');
    assert.equal(zones.filter((zone) => zone === 'UTC').length, 1);
  });

  it('selects a listed zone', () => {
    const { zones, selected } = timezoneChoices('Europe/Berlin');
    assert.equal(selected, 'Europe/Berlin');
    assert.ok(zones.includes('Europe/Berlin'));
  });

  it('keeps a stored alias that the current browser list does not contain', () => {
    // Node's ICU does not list Asia/Ho_Chi_Minh (it resolves to Asia/Saigon),
    // while Safari does — the stored value must still be present and selected.
    const { zones, selected } = timezoneChoices('Asia/Ho_Chi_Minh');
    assert.equal(selected, 'Asia/Ho_Chi_Minh');
    assert.equal(zones.filter((zone) => zone === 'Asia/Ho_Chi_Minh').length, 1);
  });
});
