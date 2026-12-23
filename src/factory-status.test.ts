import { describe, expect, it } from "vitest";
import { renderFactoryStatus, replaceFactoryStatus } from "../.github/scripts/factory-status.js";

describe("renderFactoryStatus", () => {
  it("renders escaped issue titles, states, and deployments", () => {
    const status = renderFactoryStatus({
      repositoryUrl: "https://github.com/pablonete/parauta",
      inProgress: [{ number: 21, title: "README [status] <img>", status: "In review" }],
      blocked: [{ number: 19, title: "Protect main" }],
      deployments: [{ sha: "1234567890abcdef", date: "2026-12-23" }]
    });

    expect(status).toContain(
      "[#21 README \\[status\\] &lt;img&gt;](https://github.com/pablonete/parauta/issues/21) — In review"
    );
    expect(status).toContain("[#19 Protect main](https://github.com/pablonete/parauta/issues/19)");
    expect(status).toContain("[1234567](https://github.com/pablonete/parauta/commit/1234567890abcdef) — 2026-12-23");
  });

  it("caps long lists and links to the remaining issues", () => {
    const blocked = Array.from({ length: 13 }, (_, index) => ({ number: index + 1, title: "Issue" }));
    const status = renderFactoryStatus({
      repositoryUrl: "https://github.com/pablonete/parauta",
      inProgress: [],
      blocked,
      deployments: []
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
      deployments: []
    });

    expect(status).toContain("No issues are currently in progress.");
    expect(status).toContain("No issues are currently blocked or awaiting owner action.");
    expect(status).toContain("No successful deployments recorded yet.");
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
