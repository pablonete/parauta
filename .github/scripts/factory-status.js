function escapeMarkdown(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#+.!|~-]/g, "\\$&")
    .replace(/\s+/g, " ")
    .trim();
}

const MAX_LISTED_ISSUES = 10;
const LONGEST_TODO_WAIT_DAYS = 14;
const SLOW_CI_MEDIAN_SECONDS = 10 * 60;
const MIN_CI_RUNS_FOR_FEEDBACK = 10;

export function median(values) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (sorted.length === 0) return undefined;

  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function findFactoryBottlenecks({ oldestTodo, medianCiDurationSeconds, ciRunCount }) {
  return {
    oldestTodo: oldestTodo?.daysWaiting >= LONGEST_TODO_WAIT_DAYS ? oldestTodo : undefined,
    slowCi:
      ciRunCount >= MIN_CI_RUNS_FOR_FEEDBACK &&
      medianCiDurationSeconds >= SLOW_CI_MEDIAN_SECONDS
  };
}

function formatDuration(seconds) {
  if (seconds === undefined) return "Not available";
  const totalSeconds = Math.round(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

function renderIssues(issues, repositoryUrl, emptyMessage) {
  if (issues.length === 0) {
    return `- ${emptyMessage}`;
  }

  const sorted = [...issues].sort((left, right) => left.number - right.number);
  const hidden = sorted.length - MAX_LISTED_ISSUES;
  const lines = sorted
    .slice(0, MAX_LISTED_ISSUES)
    .map((issue) => {
      const title = escapeMarkdown(issue.title);
      const status = issue.status ? ` — ${escapeMarkdown(issue.status)}` : "";
      return `- [#${issue.number} ${title}](${repositoryUrl}/issues/${issue.number})${status}`;
    });
  if (hidden > 0) {
    lines.push(`- [+${hidden} more](${repositoryUrl}/issues)`);
  }
  return lines.join("\n");
}

export function renderFactoryStatus({ repositoryUrl, inProgress, blocked, deployments, metrics }) {
  const recentDeployments =
    deployments.length === 0
      ? "- No successful deployments recorded yet."
      : deployments
          .map(
            (deployment) =>
              `- [${deployment.sha.slice(0, 7)}](${repositoryUrl}/commit/${deployment.sha}) — ${deployment.date}`
          )
          .join("\n");
  const oldestTodoIssues =
    metrics.oldestTodoIssues.length === 0
      ? "- No unblocked Todo issues are waiting."
      : metrics.oldestTodoIssues
          .map(
            (issue) =>
              `- [#${issue.number} ${escapeMarkdown(issue.title)}](${repositoryUrl}/issues/${issue.number}) — ${issue.daysWaiting} days`
          )
          .join("\n");
  const slowestCiRuns =
    metrics.slowestCiRuns.length === 0
      ? "- No completed CI runs recorded yet."
      : metrics.slowestCiRuns
          .map(
            (run) =>
              `- [${run.sha.slice(0, 7)}](${run.url}) — ${formatDuration(run.durationSeconds)}`
          )
          .join("\n");

  return [
    "### In progress",
    "",
    renderIssues(inProgress, repositoryUrl, "No issues are currently in progress."),
    "",
    "### Blocked or awaiting owner action",
    "",
    renderIssues(blocked, repositoryUrl, "No issues are currently blocked or awaiting owner action."),
    "",
    "### Factory metrics",
    "",
    `- Median issue lead time (last 90 days): ${metrics.medianLeadTimeDays === undefined ? "Not available" : `${metrics.medianLeadTimeDays} days`}.`,
    `- Median CI duration (last 30 runs): ${formatDuration(metrics.medianCiDurationSeconds)}.`,
    `- Failed deploy workflow runs (last 30 days): ${metrics.failedDeployRuns}.`,
    "",
    "#### Longest-waiting unblocked Todo issues",
    "",
    oldestTodoIssues,
    "",
    "#### Slowest recent CI runs",
    "",
    slowestCiRuns,
    "",
    "### Recently deployed",
    "",
    recentDeployments
  ].join("\n");
}

export function replaceFactoryStatus(readme, status) {
  const start = "<!-- factory-status:start -->";
  const end = "<!-- factory-status:end -->";
  const startIndex = readme.indexOf(start);
  const endIndex = readme.indexOf(end);

  if (
    startIndex < 0 ||
    endIndex < 0 ||
    endIndex < startIndex ||
    readme.indexOf(start, startIndex + 1) >= 0 ||
    readme.indexOf(end, endIndex + 1) >= 0
  ) {
    throw new Error("README must contain exactly one valid factory status marker block.");
  }

  return `${readme.slice(0, startIndex + start.length)}\n\n${status}\n${readme.slice(endIndex)}`;
}
