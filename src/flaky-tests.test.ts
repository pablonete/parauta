import { describe, expect, it, vi } from "vitest";
import { findFlakyTests, trackFlakyTests } from "../.github/scripts/flaky-tests.js";

const report = {
  suites: [
    {
      file: "app.spec.ts",
      suites: [
        {
          specs: [
            {
              title: "opens a page",
              tests: [
                { projectName: "phone-portrait", status: "flaky" },
                { projectName: "tablet-portrait", status: "expected" },
                { projectName: "tablet-landscape", status: "flaky" },
              ],
            },
            { title: "stable", tests: [{ projectName: "phone-portrait", status: "expected" }] },
            { title: "broken", tests: [{ projectName: "phone-portrait", status: "unexpected" }] },
          ],
        },
      ],
    },
  ],
};

describe("findFlakyTests", () => {
  it("returns only tests that failed then passed, grouped across projects", () => {
    expect(findFlakyTests(report)).toEqual([
      { file: "app.spec.ts", title: "opens a page", projects: ["phone-portrait", "tablet-landscape"] },
    ]);
  });
});

describe("trackFlakyTests", () => {
  function fakeGithub(open: { number: number; title: string }[]) {
    const listForRepo = vi.fn();
    const create = vi.fn().mockResolvedValue({ data: { number: 99 } });
    const createComment = vi.fn().mockResolvedValue({});
    return {
      paginate: vi.fn().mockResolvedValue(open),
      rest: { issues: { listForRepo, create, createComment } },
      create,
      createComment,
    };
  }
  const base = { report, owner: "o", repo: "r", runUrl: "https://example.com/run/1", ref: "main" };

  it("opens an issue for a new flaky test", async () => {
    const github = fakeGithub([]);
    const results = await trackFlakyTests({ ...base, github });
    expect(github.create).toHaveBeenCalledOnce();
    expect(results).toEqual([
      { title: "Flaky test: app.spec.ts > opens a page", number: 99, action: "created" },
    ]);
  });

  it("comments on the existing open issue instead of duplicating it", async () => {
    const github = fakeGithub([{ number: 7, title: "Flaky test: app.spec.ts > opens a page" }]);
    const results = await trackFlakyTests({ ...base, github });
    expect(github.create).not.toHaveBeenCalled();
    expect(github.createComment).toHaveBeenCalledWith(expect.objectContaining({ issue_number: 7 }));
    expect(results[0].action).toBe("commented");
  });

  it("does nothing when no test is flaky", async () => {
    const github = fakeGithub([]);
    expect(await trackFlakyTests({ ...base, report: { suites: [] }, github })).toEqual([]);
    expect(github.paginate).not.toHaveBeenCalled();
  });
});
