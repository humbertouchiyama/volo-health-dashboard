import { useEffect, useReducer } from 'react';
import { AppState } from 'react-native';

// Unchanged data does not re-render, so a label that depends on today's date must ask for it.
export function useRerenderOnReturn(): () => void {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => next === 'active' && rerender());
    return () => subscription.remove();
  }, []);
  return rerender;
}
