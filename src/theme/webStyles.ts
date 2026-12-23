import { Platform } from 'react-native';
import { colors } from './tokens';

/** Spread on a row that draws the border around a bare field, so the focus frame goes around the row. */
export const fieldBox: any = Platform.OS === 'web' ? { dataSet: { field: 'box' } } : {};

/**
 * What a mouse and a keyboard need and a finger doesn't: a visible focus ring
 * when moving with Tab, a hover reaction, no animation for people who asked
 * their system for less of it. Web only, added once by the root layout.
 */
export function addWebStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || document.getElementById('sevizi-web')) return;
  const style = document.createElement('style');
  style.id = 'sevizi-web';
  style.textContent = `
    :focus-visible { outline: 3px solid ${colors.vert}; outline-offset: 2px; }
    input, textarea { min-width: 0; }
    input:focus-visible, textarea:focus-visible { outline: 2px solid ${colors.vertDark}; outline-offset: 0; }
    /* A field with its icon inside a box: frame the box, not the bare text inside it. */
    @supports selector(:has(a)) {
      div:has(> svg):has(> input:focus-visible) { outline: 2px solid ${colors.vertDark}; }
      div:has(> svg) > input:focus-visible { outline: none; }
    }
    [data-field]:has(> input:focus-visible) { outline: 2px solid ${colors.vertDark}; }
    [data-field] > input:focus-visible { outline: none; }
    @media (hover: hover) {
      button:not([disabled]), a, [role="link"], [role="button"], [role="radio"] { transition: filter .15s ease; }
      button:not([disabled]):hover, [role="link"]:hover, [role="button"]:not([aria-disabled="true"]):hover, [role="radio"]:hover { filter: brightness(.96); }
      [role="navigation"] [role="link"]:hover { filter: brightness(1.35); }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
    }`;
  document.head.appendChild(style);
}
