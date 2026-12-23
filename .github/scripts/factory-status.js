function escapeMarkdown(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#+.!|~-]/g, "\\$&")
    .replace(/\s+/g, " ")
    .trim();
}

function renderIssues(issues, repositoryUrl, emptyMessage) {
  if (issues.length === 0) {
    return `- ${emptyMessage}`;
  }

  return [...issues]
    .sort((left, right) => left.number - right.number)
    .map((issue) => {
      const title = escapeMarkdown(issue.title);
      const status = issue.status ? ` — ${escapeMarkdown(issue.status)}` : "";
      return `- [#${issue.number} ${title}](${repositoryUrl}/issues/${issue.number})${status}`;
    })
    .join("\n");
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
    "### Blocked, in backlog, or awaiting owner action",
    "",
    renderIssues(blocked, repositoryUrl, "No issues are currently blocked, in backlog, or awaiting owner action."),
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
