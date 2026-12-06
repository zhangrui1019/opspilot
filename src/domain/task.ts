export type TaskStatus = 'todo' | 'done';

/**
 * A task always belongs to exactly one tenant. The tenant id is never accepted
 * from request bodies; it is resolved from the authenticated team context.
 */
export interface Task {
  id: number;
  tenantId: string;
  title: string;
  assignee: string;
  dueAt: string;
  status: TaskStatus;
  source: string;
  createdAt: string;
  completedAt: string | null;
}

export interface AssigneeSummary {
  assignee: string;
  total: number;
  done: number;
}

export interface TaskSummary {
  total: number;
  done: number;
  overdue: number;
  open: number;
  completionRate: number;
  byAssignee: AssigneeSummary[];
}
