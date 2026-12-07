import { describe, expect, it } from "vitest";
import { extractUrls, normalizeUrl } from "./urls.ts";

const LEVER_ID = "ad208490-4052-4f91-a57e-433f2d1e484b";

describe("extractUrls", () => {
  it("finds links in lists, CSV, prose and bookmark exports", () => {
    const text = `
      https://a.test/1
      title,url
      "Engineer",https://a.test/2,notes
      Check this out (https://a.test/3).
      <DT><A HREF="https://a.test/4?x=1&amp;y=2" ADD_DATE="1">Job</A>
      https://a.test/1
    `;
    expect(extractUrls(text)).toEqual([
      "https://a.test/1",
      "https://a.test/2",
      "https://a.test/3",
      "https://a.test/4?x=1&y=2",
    ]);
  });
});

describe("normalizeUrl", () => {
  it.each([
    [
      "http://boards.greenhouse.io/acme/jobs/123?gh_src=abc&utm_source=li#app",
      "https://job-boards.greenhouse.io/acme/jobs/123",
      { kind: "job", ats: "greenhouse", board: "acme", jobId: "123" },
    ],
    [
      "https://boards.greenhouse.io/embed/job_app?for=acme&token=123",
      "https://job-boards.greenhouse.io/acme/jobs/123",
      { kind: "job", ats: "greenhouse" },
    ],
    [
      `https://jobs.lever.co/leverdemo/${LEVER_ID}/apply?lever-source=LinkedIn`,
      `https://jobs.lever.co/leverdemo/${LEVER_ID}`,
      { kind: "job", ats: "lever" },
    ],
    [
      `https://jobs.ashbyhq.com/Ashby/${LEVER_ID}/application?utm_campaign=x`,
      `https://jobs.ashbyhq.com/Ashby/${LEVER_ID}`,
      { kind: "job", ats: "ashby", board: "Ashby" },
    ],
    [
      "https://boards.greenhouse.io/acme",
      "https://job-boards.greenhouse.io/acme",
      { kind: "board", ats: "greenhouse" },
    ],
    ["https://jobs.lever.co/acme/", "https://jobs.lever.co/acme", { kind: "board", ats: "lever" }],
    [
      "https://www.linkedin.com/jobs/view/senior-engineer-at-acme-4012345678/?trk=public_jobs&refId=x",
      "https://www.linkedin.com/jobs/view/4012345678",
      { kind: "linkedin_job", jobId: "4012345678" },
    ],
    [
      "https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=eng",
      "https://www.linkedin.com/jobs/view/4012345678",
      { kind: "linkedin_job" },
    ],
    [
      "https://Careers.Acme.com/jobs/42/?utm_medium=x&gh_jid=99&b=2",
      "https://careers.acme.com/jobs/42?b=2&gh_jid=99",
      { kind: "generic", ats: null },
    ],
    [
      "https://acme.wd5.myworkdayjobs.com/en-US/careers/job/NYC/Engineer_R1",
      "https://acme.wd5.myworkdayjobs.com/en-US/careers/job/NYC/Engineer_R1",
      { kind: "generic", ats: "workday" },
    ],
  ])("%s", (raw, url, kind) => {
    const result = normalizeUrl(raw);
    expect(result.url).toBe(url);
    expect(result.kind).toMatchObject(kind);
  });

  it("rejects non-web links", () => {
    expect(() => normalizeUrl("mailto:jobs@acme.com")).toThrow();
    expect(() => normalizeUrl("not a url")).toThrow();
  });
});
