import { createContext, useContext } from 'react';

export type ToastTone = 'success' | 'info' | 'error';
export type ToastInput = {
  title: string;
  body?: string;
  tone?: ToastTone;
  /** Optional link (e.g. "Open the mix page"); opens in the same tab. */
  action?: { label: string; href: string };
  /** ms before it hides; errors stay longer by default. */
  duration?: number;
};

export const ToastContext = createContext<(t: ToastInput) => void>(() => {});

/** Shows a toast: `const toast = useToast(); toast({ title: 'Link copied' })`. */
export const useToast = () => useContext(ToastContext);
