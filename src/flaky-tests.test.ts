import { describe, expect, it, vi } from "vitest";
import { findFlakyTests, trackFlakyTests } from "../.github/scripts/flaky-tests.js";

const report = {
  suites: [
    {
      file: "app.spec.ts",
      suites: [
        {
          title: "notebook",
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
      { file: "app.spec.ts", title: "notebook › opens a page", projects: ["phone-portrait", "tablet-landscape"] },
    ]);
  });
});

describe("findFlakyTests with same titles", () => {
  it("keeps tests with the same title in different describe blocks apart", () => {
    const flaky = { projectName: "phone-portrait", status: "flaky" };
    const tests = findFlakyTests({
      suites: [
        {
          file: "app.spec.ts",
          title: "app.spec.ts",
          suites: [
            { title: "notebook list", specs: [{ title: "opens", tests: [flaky] }] },
            { title: "page view", specs: [{ title: "opens", tests: [flaky] }] },
          ],
        },
      ],
    });
    expect(tests.map((test) => test.title)).toEqual(["notebook list › opens", "page view › opens"]);
  });
});

describe("trackFlakyTests", () => {
  const marker = '<!-- flaky-test: ["app.spec.ts","notebook › opens a page"] -->';
  function fakeGithub(open: { number: number; title: string; body?: string; comments?: number; user?: { type: string } }[]) {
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
      { title: "Flaky test: app.spec.ts > notebook › opens a page", number: 99, action: "created" },
    ]);
  });

  it("comments on the existing open issue instead of duplicating it", async () => {
    const github = fakeGithub([
      { number: 7, title: "Flaky test: app.spec.ts > notebook › opens a page", body: marker, comments: 0, user: { type: "Bot" } },
    ]);
    const results = await trackFlakyTests({ ...base, github });
    expect(github.create).not.toHaveBeenCalled();
    expect(github.createComment).toHaveBeenCalledWith(expect.objectContaining({ issue_number: 7 }));
    expect(results[0].action).toBe("commented");
  });

  it("ignores same-titled issues not created by the tracker", async () => {
    const github = fakeGithub([
      { number: 7, title: "Flaky test: app.spec.ts > notebook › opens a page", body: "hi", user: { type: "User" } },
    ]);
    await trackFlakyTests({ ...base, github });
    expect(github.create).toHaveBeenCalledOnce();
  });

  it("stops commenting once an issue has many comments", async () => {
    const github = fakeGithub([
      { number: 7, title: "Flaky test: app.spec.ts > notebook › opens a page", body: marker, comments: 20, user: { type: "Bot" } },
    ]);
    const results = await trackFlakyTests({ ...base, github });
    expect(github.createComment).not.toHaveBeenCalled();
    expect(results[0].action).toBe("skipped");
  });

  it("does nothing when no test is flaky", async () => {
    const github = fakeGithub([]);
    expect(await trackFlakyTests({ ...base, report: { suites: [] }, github })).toEqual([]);
    expect(github.paginate).not.toHaveBeenCalled();
  });
});
