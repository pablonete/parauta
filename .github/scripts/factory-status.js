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

export const FEEDBACK_COOLDOWN_DAYS = 30;
const BOT_COMMIT_PREFIX = "Update factory status in README";

// CI runs that only refresh the README snapshot are excluded so merging the
// bot PR does not change the metrics it just published.
export function selectCiRuns(runs, limit = 30) {
  return runs
    .filter(
      (run) =>
        run.status === "completed" &&
        run.conclusion === "success" &&
        run.run_started_at &&
        run.updated_at &&
        !run.head_commit?.message?.startsWith(BOT_COMMIT_PREFIX)
    )
    .slice(0, limit)
    .map((run) => ({
      sha: run.head_sha,
      url: run.html_url,
      durationSeconds: Math.max(0, (Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 1000)
    }));
}

// Latest move into Todo; falls back to the last update so newly approved old
// issues do not trigger an immediate alert when no status event is available.
export function todoWaitingSince({ statusEvents = [], updatedAt }) {
  const moves = statusEvents
    .filter((event) => event?.status === "Todo" && event.createdAt)
    .map((event) => Date.parse(event.createdAt));
  return moves.length > 0 ? Math.max(...moves) : Date.parse(updatedAt);
}

// Feedback is skipped while an issue with the same title is open or was closed
// within the cooldown, so closing one while the condition persists never spams.
export function planFactoryFeedback({ bottlenecks, existingIssues, ciRunCount, medianCiDurationSeconds, repositoryUrl, now }) {
  const cutoff = now - FEEDBACK_COOLDOWN_DAYS * 86_400_000;
  const blocked = new Set(
    existingIssues
      .filter((issue) => issue.state === "open" || Date.parse(issue.closed_at) >= cutoff)
      .map((issue) => issue.title)
  );
  const feedback = [];
  if (bottlenecks.oldestTodo) {
    const issue = bottlenecks.oldestTodo;
    feedback.push({
      title: `Factory lead-time bottleneck: #${issue.number}`,
      body: `Unblocked Todo issue [#${issue.number} ${escapeMarkdown(issue.title)}](${repositoryUrl}/issues/${issue.number}) has been waiting ${issue.daysWaiting} days. The factory review threshold is ${LONGEST_TODO_WAIT_DAYS} days.\n\nInvestigate the blocker in delivery flow and propose an improvement.`
    });
  }
  if (bottlenecks.slowCi) {
    feedback.push({
      title: "Factory CI bottleneck: median verification is at least 10 minutes",
      body: `The median duration of the last ${ciRunCount} successful CI runs on main is ${Math.round(medianCiDurationSeconds)} seconds, at or above the 10-minute factory review threshold.\n\nInvestigate the slowest recent runs and propose an improvement.`
    });
  }
  return feedback.filter((item) => !blocked.has(item.title));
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
