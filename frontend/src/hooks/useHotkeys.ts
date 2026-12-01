import { useEffect, useRef } from 'react';

type Handlers = {
  /** `/` outside editable fields. */
  onSlash?: () => void;
  /** Esc anywhere. Return true when the key was handled. */
  onEscape?: () => boolean | void;
};

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
  }
  return false;
}

/**
 * Global shortcuts (DESIGN_SYSTEM §7). Ctrl/⌘+Enter lives on the composer
 * textarea itself. Space is deliberately not bound: it already scrolls the
 * page and activates the focused button, and the YouTube player handles it.
 */
export function useHotkeys(handlers: Handlers) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (ref.current.onEscape?.()) e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable(e.target)) {
        if (ref.current.onSlash) {
          e.preventDefault();
          ref.current.onSlash();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
