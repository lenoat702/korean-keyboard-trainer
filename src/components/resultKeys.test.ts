import { describe, expect, it } from 'vitest';
import { SHORTCUT_GRACE_MS, shortcutBlocked } from './resultKeys';

/** A key event aimed at an element that matches the given selector (or at the page body). */
function key(code: string, opts: { repeat?: boolean; inside?: string } = {}): KeyboardEvent {
  const target = {
    isContentEditable: false,
    closest: (selector: string) => (opts.inside && selector.split(',').some((s) => s.trim() === opts.inside) ? {} : null),
  };
  return { code, repeat: opts.repeat ?? false, defaultPrevented: false, target } as unknown as KeyboardEvent;
}

const longAgo = performance.now() - SHORTCUT_GRACE_MS - 1;

describe('shortcutBlocked', () => {
  it('lets a fresh press through once the screen has been up a moment', () => {
    expect(shortcutBlocked(key('KeyR'), longAgo)).toBe(false);
    expect(shortcutBlocked(key('Enter'), longAgo)).toBe(false);
  });

  it('ignores keys while the player is still typing the round that just ended', () => {
    expect(shortcutBlocked(key('KeyR'), performance.now())).toBe(true);
    expect(shortcutBlocked(key('Enter'), performance.now() - 100)).toBe(true);
  });

  it('ignores a held key', () => {
    expect(shortcutBlocked(key('Enter', { repeat: true }), longAgo)).toBe(true);
  });

  it('leaves Enter to a focused button, but still allows R there', () => {
    expect(shortcutBlocked(key('Enter', { inside: 'button' }), longAgo)).toBe(true);
    expect(shortcutBlocked(key('KeyR', { inside: 'button' }), longAgo)).toBe(false);
  });

  it('leaves every key to a form field', () => {
    expect(shortcutBlocked(key('KeyR', { inside: 'input' }), longAgo)).toBe(true);
  });
});
