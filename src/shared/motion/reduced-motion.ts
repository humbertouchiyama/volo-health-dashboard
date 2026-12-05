import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, type EmitterSubscription } from 'react-native';

// Live reduced-motion store; Reanimated's useReducedMotion is read once at start (u1 spec Design 1).
let current = false;
let sequence = 0;
let subscription: EmitterSubscription | null = null;
const listeners = new Set<() => void>();

function apply(reduced: boolean) {
  if (reduced === current) return;
  current = reduced;
  listeners.forEach((listener) => listener());
}

function refresh() {
  const mine = ++sequence;
  Promise.resolve(AccessibilityInfo.isReduceMotionEnabled())
    .then((reduced) => {
      // A newer query or event wins over this answer (u1 plan Review 1).
      if (mine === sequence) apply(reduced === true);
    })
    .catch(() => {});
}

function onChange(reduced: boolean) {
  sequence++;
  apply(reduced === true);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', onChange);
    refresh();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      subscription?.remove();
      subscription = null;
    }
  };
}

function getSnapshot() {
  return current;
}

refresh();

export function useMotionReduced(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
