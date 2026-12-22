/**
 * Shortcuts on a results screen (Enter for next, R for retry) share a problem: the screen can
 * appear while the player is still typing. In the Korean layout R is ㄱ and Enter submits a
 * word, so the next keystroke of the round that just ended would dismiss the results unread.
 */

/** How long a results screen ignores its shortcuts after it appears. */
export const SHORTCUT_GRACE_MS = 700;

/**
 * True when a key press should not trigger a results-screen shortcut:
 * the screen has only just appeared, the key is auto-repeating, or the press already belongs
 * to a control (Enter on a focused button activates that button, and form fields take their own keys).
 */
export function shortcutBlocked(e: KeyboardEvent, shownAt: number): boolean {
  if (e.repeat || e.defaultPrevented || performance.now() - shownAt < SHORTCUT_GRACE_MS) return true;
  const el = e.target as Partial<HTMLElement> | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.isContentEditable || el.closest('input, select, textarea')) return true;
  return e.code === 'Enter' && el.closest('button, a[href], summary') !== null;
}
