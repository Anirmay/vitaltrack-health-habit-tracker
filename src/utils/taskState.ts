import type { CategoryType } from '../types';

export type TaskCellState = 'pending' | 'completed' | 'not_completed';

export function getTaskCellState(
  completed?: boolean | null,
  dismissed?: boolean | null,
): TaskCellState {
  if (completed) return 'completed';
  if (dismissed) return 'not_completed';
  return 'pending';
}

export function getNextTaskCellState(
  category: CategoryType,
  current: TaskCellState,
): TaskCellState {
  if (category === 'exercise') {
    return current === 'completed' ? 'pending' : 'completed';
  }
  if (current === 'pending') return 'completed';
  if (current === 'completed') return 'not_completed';
  return 'pending';
}

export function taskStateToFlags(state: TaskCellState): {
  completed: boolean;
  dismissed: boolean;
} {
  if (state === 'completed') return { completed: true, dismissed: false };
  if (state === 'not_completed') return { completed: false, dismissed: true };
  return { completed: false, dismissed: false };
}

export function isThreeStateCategory(category: CategoryType): boolean {
  return category === 'meal' || category === 'protein';
}
