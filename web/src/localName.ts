// "The name you'd like us to call you" lives in this browser's localStorage and nowhere else.
// Never pass it to the API, a URL, a cookie, a log or any reporting tool.
import { useSyncExternalStore } from 'react';

const KEY = 'mindease:name';
const listeners = new Set<() => void>();

export function getName(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return ''; // storage unavailable (blocked or private mode): the app simply greets without a name
  }
}

/** Saves the trimmed name; an empty value removes it. */
export function saveName(value: string): void {
  const name = value.trim().slice(0, 40);
  try {
    if (name) localStorage.setItem(KEY, name);
    else localStorage.removeItem(KEY);
  } catch {
    // ignore, see getName
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener('storage', notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener('storage', notify);
  };
}

export const useLocalName = () => useSyncExternalStore(subscribe, getName);
