const TITLE_PREFIX = "Flaky test: ";

export function findFlakyTests(report) {
  const flaky = new Map();

  function visit(suite, file) {
    const suiteFile = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        if (test.status !== "flaky") continue;
        const specFile = spec.file ?? suiteFile;
        const key = `${specFile}\u0000${spec.title}`;
        const entry = flaky.get(key) ?? { file: specFile, title: spec.title, projects: [] };
        if (!entry.projects.includes(test.projectName)) entry.projects.push(test.projectName);
        flaky.set(key, entry);
      }
    }
    for (const child of suite.suites ?? []) visit(child, suiteFile);
  }

  for (const suite of report.suites ?? []) visit(suite, suite.file);
  return [...flaky.values()].sort((a, b) => `${a.file} ${a.title}`.localeCompare(`${b.file} ${b.title}`));
}

export function flakyIssueTitle(test) {
  return `${TITLE_PREFIX}${test.file} > ${test.title}`.replace(/\s+/g, " ").trim();
}

export function renderFlakyComment(test, { runUrl, ref }) {
  const projects = test.projects.map((project) => `\`${project}\``).join(", ");
  return [
    `This test failed and then passed on retry.`,
    ``,
    `- Projects: ${projects}`,
    `- Ref: \`${ref}\``,
    `- Run: ${runUrl}`,
  ].join("\n");
}

export function renderFlakyIssueBody(test, context) {
  return [
    `A test failed and then passed on retry in CI, so it is flaky.`,
    ``,
    `- Test: \`${test.file}\` > ${test.title}`,
    ``,
    renderFlakyComment(test, context),
    ``,
    `Later flaky runs of this test are added as comments. Fix the root cause rather than adding retries.`,
  ].join("\n");
}

export async function trackFlakyTests({ report, github, owner, repo, runUrl, ref }) {
  const tests = findFlakyTests(report);
  if (tests.length === 0) return [];

  const open = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const openByTitle = new Map(open.filter((issue) => !issue.pull_request).map((issue) => [issue.title, issue]));
  const results = [];

  for (const test of tests) {
    const title = flakyIssueTitle(test);
    const existing = openByTitle.get(title);
    if (existing) {
      await github.rest.issues.createComment({
        owner,
        repo,
        issue_number: existing.number,
        body: renderFlakyComment(test, { runUrl, ref }),
      });
      results.push({ title, number: existing.number, action: "commented" });
    } else {
      const created = await github.rest.issues.create({
        owner,
        repo,
        title,
        body: renderFlakyIssueBody(test, { runUrl, ref }),
      });
      results.push({ title, number: created.data.number, action: "created" });
    }
  }
  return results;
}
