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

export function renderFactoryStatus({ repositoryUrl, inProgress, blocked, deployments }) {
  const recentDeployments =
    deployments.length === 0
      ? "- No successful deployments recorded yet."
      : deployments
          .map(
            (deployment) =>
              `- [${deployment.sha.slice(0, 7)}](${repositoryUrl}/commit/${deployment.sha}) — ${deployment.date}`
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
