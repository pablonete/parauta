import { describe, expect, it } from "vitest";
import {
  findFactoryBottlenecks,
  median,
  planFactoryFeedback,
  renderFactoryStatus,
  selectCiRuns,
  todoWaitingSince,
  replaceFactoryStatus
} from "../.github/scripts/factory-status.js";

const emptyMetrics = {
  medianLeadTimeDays: undefined,
  medianCiDurationSeconds: undefined,
  failedDeployRuns: 0,
  oldestTodoIssues: [],
  slowestCiRuns: []
};

describe("renderFactoryStatus", () => {
  it("renders escaped issue titles, states, and deployments", () => {
    const status = renderFactoryStatus({
      repositoryUrl: "https://github.com/pablonete/parauta",
      inProgress: [{ number: 21, title: "README [status] <img>", status: "In review" }],
      blocked: [{ number: 19, title: "Protect main" }],
      deployments: [{ sha: "1234567890abcdef", date: "2026-12-23" }],
      metrics: {
        medianLeadTimeDays: 4.5,
        medianCiDurationSeconds: 125,
        failedDeployRuns: 2,
        oldestTodoIssues: [{ number: 42, title: "A [slow] issue", daysWaiting: 18 }],
        slowestCiRuns: [{ sha: "abcdef1234567890", url: "https://github.com/actions/runs/123", durationSeconds: 745 }]
      }
    });

    expect(status).toContain(
      "[#21 README \\[status\\] &lt;img&gt;](https://github.com/pablonete/parauta/issues/21) — In review"
    );
    expect(status).toContain("[#19 Protect main](https://github.com/pablonete/parauta/issues/19)");
    expect(status).toContain("[1234567](https://github.com/pablonete/parauta/commit/1234567890abcdef) — 2026-12-23");
    expect(status).toContain("Median issue lead time (last 90 days): 4.5 days.");
    expect(status).toContain("Median CI duration (last 30 runs): 2m 5s.");
    expect(status).toContain("Failed deploy workflow runs (last 30 days): 2.");
    expect(status).toContain("[#42 A \\[slow\\] issue](https://github.com/pablonete/parauta/issues/42) — 18 days");
    expect(status).toContain("[abcdef1](https://github.com/actions/runs/123) — 12m 25s");
  });

  it("caps long lists and links to the remaining issues", () => {
    const blocked = Array.from({ length: 13 }, (_, index) => ({ number: index + 1, title: "Issue" }));
    const status = renderFactoryStatus({
      repositoryUrl: "https://github.com/pablonete/parauta",
      inProgress: [],
      blocked,
      deployments: [],
      metrics: emptyMetrics
    });

    expect(status).toContain("[#10 Issue]");
    expect(status).not.toContain("[#11 Issue]");
    expect(status).toContain("[+3 more](https://github.com/pablonete/parauta/issues)");
  });

  it("renders explicit empty states", () => {
    const status = renderFactoryStatus({
      repositoryUrl: "https://github.com/pablonete/parauta",
      inProgress: [],
      blocked: [],
      deployments: [],
      metrics: emptyMetrics
    });

    expect(status).toContain("No issues are currently in progress.");
    expect(status).toContain("No issues are currently blocked or awaiting owner action.");
    expect(status).toContain("No successful deployments recorded yet.");
    expect(status).toContain("No unblocked Todo issues are waiting.");
    expect(status).toContain("No completed CI runs recorded yet.");
    expect(status).toContain("Median issue lead time (last 90 days): Not available.");
  });
});

describe("factory metric helpers", () => {
  it("calculates a median and ignores non-finite values", () => {
    expect(median([7, 1, 5, Number.NaN])).toBe(5);
    expect(median([1, 5, 3, 7])).toBe(4);
    expect(median([])).toBeUndefined();
  });

  it("flags only persistent or actionable bottlenecks", () => {
    expect(
      findFactoryBottlenecks({
        oldestTodo: { number: 4, title: "Old issue", daysWaiting: 14 },
        medianCiDurationSeconds: 600,
        ciRunCount: 10
      })
    ).toEqual({
      oldestTodo: { number: 4, title: "Old issue", daysWaiting: 14 },
      slowCi: true
    });
    expect(
      findFactoryBottlenecks({
        oldestTodo: { number: 4, title: "Recent issue", daysWaiting: 13 },
        medianCiDurationSeconds: 900,
        ciRunCount: 9
      })
    ).toEqual({ oldestTodo: undefined, slowCi: false });
  });
});

describe("replaceFactoryStatus", () => {
  it("replaces only the content inside the marker block", () => {
    expect(
      replaceFactoryStatus(
        "Before\n<!-- factory-status:start -->\nOld content\n<!-- factory-status:end -->\nAfter\n",
        "New content"
      )
    ).toBe("Before\n<!-- factory-status:start -->\n\nNew content\n<!-- factory-status:end -->\nAfter\n");
  });

  it("is idempotent after inserting a generated status", () => {
    const readme = "<!-- factory-status:start -->\nOld content\n<!-- factory-status:end -->";
    const updated = replaceFactoryStatus(readme, "Current status");

    expect(replaceFactoryStatus(updated, "Current status")).toBe(updated);
  });

  it("fails when the README markers are missing or duplicated", () => {
    expect(() => replaceFactoryStatus("No markers", "status")).toThrow(/exactly one/);
    expect(() =>
      replaceFactoryStatus(
        "<!-- factory-status:start -->a<!-- factory-status:end -->\n<!-- factory-status:start -->b",
        "status"
      )
    ).toThrow(/exactly one/);
  });
});

describe("factory feedback planning", () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  const input = {
    bottlenecks: { oldestTodo: { number: 4, title: "Old [issue]", daysWaiting: 20 }, slowCi: true },
    ciRunCount: 12,
    medianCiDurationSeconds: 700,
    repositoryUrl: "https://github.com/pablonete/parauta",
    now
  };

  it("builds escaped bodies for both bottlenecks", () => {
    const feedback = planFactoryFeedback({ ...input, existingIssues: [] });

    expect(feedback).toHaveLength(2);
    expect(feedback[0].body).toContain("[#4 Old \\[issue\\]](https://github.com/pablonete/parauta/issues/4)");
    expect(feedback[1].body).toContain("700 seconds");
  });

  it("skips open and recently closed issues but not old closed ones", () => {
    const [lead, ci] = planFactoryFeedback({ ...input, existingIssues: [] });
    expect(
      planFactoryFeedback({
        ...input,
        existingIssues: [
          { title: lead.title, state: "open" },
          { title: ci.title, state: "closed", closed_at: "2026-12-25T00:00:00Z" }
        ]
      })
    ).toEqual([]);
    expect(
      planFactoryFeedback({
        ...input,
        existingIssues: [{ title: ci.title, state: "closed", closed_at: "2026-10-01T00:00:00Z" }]
      }).map((item) => item.title)
    ).toEqual([lead.title, ci.title]);
  });
});

describe("factory metric inputs", () => {
  it("ignores failed runs and README refresh commits in CI metrics", () => {
    const run = (overrides: object) => ({
      status: "completed",
      conclusion: "success",
      run_started_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:02:00Z",
      head_sha: "abc",
      html_url: "https://example.com/run",
      head_commit: { message: "Add feature" },
      ...overrides
    });

    expect(
      selectCiRuns([
        run({}),
        run({ conclusion: "failure" }),
        run({ conclusion: "cancelled" }),
        run({ head_commit: { message: "Update factory status in README (#9)" } })
      ])
    ).toEqual([{ sha: "abc", url: "https://example.com/run", durationSeconds: 120 }]);
  });

  it("counts waiting time from the latest move into Todo", () => {
    expect(
      todoWaitingSince({
        statusEvents: [
          { status: "Todo", createdAt: "2026-12-01T00:00:00Z" },
          { status: "In progress", createdAt: "2026-12-05T00:00:00Z" },
          { status: "Todo", createdAt: "2026-12-10T00:00:00Z" }
        ],
        updatedAt: "2026-12-20T00:00:00Z"
      })
    ).toBe(Date.parse("2026-12-10T00:00:00Z"));
    expect(todoWaitingSince({ statusEvents: [], updatedAt: "2026-12-20T00:00:00Z" })).toBe(
      Date.parse("2026-12-20T00:00:00Z")
    );
  });
});
