export interface FactoryIssue {
  number: number;
  title: string;
  status?: string;
}

export interface FactoryDeployment {
  sha: string;
  date: string;
}

export function renderFactoryStatus(input: {
  repositoryUrl: string;
  inProgress: FactoryIssue[];
  blocked: FactoryIssue[];
  deployments: FactoryDeployment[];
}): string;

export function replaceFactoryStatus(readme: string, status: string): string;
