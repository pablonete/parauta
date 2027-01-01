export interface FactoryIssue {
  number: number;
  title: string;
  status?: string;
}

export interface FactoryDeployment {
  sha: string;
  date: string;
}

export interface FactoryMetricIssue extends FactoryIssue {
  daysWaiting: number;
}

export interface FactoryCiRun {
  sha: string;
  url: string;
  durationSeconds: number;
}

export interface FactoryMetrics {
  medianLeadTimeDays?: number;
  medianCiDurationSeconds?: number;
  failedDeployRuns: number;
  oldestTodoIssues: FactoryMetricIssue[];
  slowestCiRuns: FactoryCiRun[];
}

export function median(values: number[]): number | undefined;

export function findFactoryBottlenecks(input: {
  oldestTodo?: FactoryMetricIssue;
  medianCiDurationSeconds?: number;
  ciRunCount: number;
}): {
  oldestTodo: FactoryMetricIssue | undefined;
  slowCi: boolean;
};

export function renderFactoryStatus(input: {
  repositoryUrl: string;
  inProgress: FactoryIssue[];
  blocked: FactoryIssue[];
  deployments: FactoryDeployment[];
  metrics: FactoryMetrics;
}): string;

export function replaceFactoryStatus(readme: string, status: string): string;
