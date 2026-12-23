export interface FlakyTest {
  file: string;
  title: string;
  projects: string[];
}

export interface FlakyContext {
  runUrl: string;
  ref: string;
}

export function findFlakyTests(report: unknown): FlakyTest[];
export function flakyIssueTitle(test: FlakyTest): string;
export function renderFlakyComment(test: FlakyTest, context: FlakyContext): string;
export function renderFlakyIssueBody(test: FlakyTest, context: FlakyContext): string;
export function trackFlakyTests(input: {
  report: unknown;
  github: unknown;
  owner: string;
  repo: string;
  runUrl: string;
  ref: string;
}): Promise<{ title: string; number: number; action: "created" | "commented" | "skipped" }[]>;
