// Branch and pull requests as each app writes them down, read out of entries and transcript lines shaped like the
// real ones.
import { describe, expect, it } from "vitest";
import { codexGit, desktopGit, prLine, transcriptGit } from "./sessionGit.js";

const pr = (prNumber: number, branch: string, state: string, extra: Record<string, unknown> = {}) => ({ prNumber, repo: "acme/afterframe", host: "github.com", provider: "github", url: `https://github.com/acme/afterframe/pull/${prNumber}`, branch, state, baseRef: "main", ...extra });

describe("desktopGit", () => {
  it("lists the session's own pull requests, the open ones first and then the newest, without the ones it only looked at", () => {
    const git = desktopGit({ prs: [pr(345, "perf/colors", "MERGED", { own: true }), pr(372, "fix/wheel", "MERGED", { onlySeen: true }), pr(384, "perf/canvas-save", "MERGED", { own: true }), pr(380, "fix/staging-rename", "OPEN"), pr(351, "fix/backdoor", "CLOSED", { dismissed: true })] });
    expect(git?.prs.map((p) => [p.number, p.state])).toEqual([
      [380, "open"],
      [384, "merged"],
      [351, "closed"],
      [345, "merged"],
    ]);
    expect(git?.prs[0]).toEqual({ number: 380, url: "https://github.com/acme/afterframe/pull/380", repo: "acme/afterframe", branch: "fix/staging-rename", state: "open" });
  });

  it("takes the branch of a pull request still open, then the branch last begun, then the worktree's own", () => {
    const worked = { workedBranches: ["fix/a", "main", "fix/b"], writtenBranches: ["/repo\0fix/a", "/repo\0fix/z"], branch: "claude/kind-name-1e13f9" };
    expect(desktopGit({ ...worked, prs: [pr(7, "fix/a", "OPEN"), pr(9, "fix/b", "MERGED")] })?.branch).toBe("fix/a");
    expect(desktopGit({ ...worked, prs: [pr(9, "fix/b", "MERGED")] })?.branch).toBe("fix/b");
    // An entry from before `workedBranches`: each written branch carries its repository in front.
    expect(desktopGit({ writtenBranches: ["/repo\0fix/a", "/repo\0fix/z"], branch: "claude/kind-name-1e13f9" })?.branch).toBe("fix/z");
    // A session in its own worktree that has not committed anywhere else yet.
    expect(desktopGit({ workedBranches: null, writtenBranches: [], branch: "claude/kind-name-1e13f9", sourceBranch: "main" })).toEqual({ branch: "claude/kind-name-1e13f9", prs: [] });
  });

  it("reads the one pull request of an entry written before the list existed", () => {
    expect(desktopGit({ prNumber: 19, prUrl: "https://github.com/acme/afterframe/pull/19", prRepository: "acme/afterframe", prState: "MERGED" })).toEqual({ branch: "", prs: [{ number: 19, url: "https://github.com/acme/afterframe/pull/19", repo: "acme/afterframe", branch: "", state: "merged" }] });
  });

  it("says nothing for a session that touched no branch, and skips what does not look like a pull request", () => {
    expect(desktopGit({ title: "just a question", workedBranches: null, writtenBranches: [] })).toBeUndefined();
    expect(desktopGit({ prs: [{ prNumber: "12", url: "https://github.com/a/b/pull/12" }, { prNumber: 12, url: "javascript:alert(1)" }, "nope", null], branch: "HEAD" })).toBeUndefined();
  });
});

describe("transcriptGit", () => {
  const line = (o: Record<string, unknown>) => JSON.stringify(o);
  const said = (gitBranch: string) => line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: 'the field "gitBranch":"decoy" quoted in a reply' }] }, cwd: "/work/api", gitBranch });
  const link = (prNumber: number) => line({ type: "pr-link", sessionId: "s", prNumber, prUrl: `https://github.com/acme/api/pull/${prNumber}`, prRepository: "acme/api", timestamp: "2026-11-23T08:06:00.180Z" });

  it("takes the branch of the last conversation line, looking past a detached checkout", () => {
    expect(transcriptGit([said("main"), said("fix/upload-retry"), said("HEAD")].join("\n"))?.branch).toBe("fix/upload-retry");
    expect(transcriptGit([said("HEAD"), said("HEAD")].join("\n"))).toBeUndefined();
  });

  it("collects the pull requests the session was linked to, each once, and skips a line cut at the edge", () => {
    const text = [link(41).slice(30), said("fix/upload-retry"), link(42), link(42), link(57), '{"type":"pr-link","sessionId":"s","prNum'].join("\n");
    expect(transcriptGit(text)).toEqual({
      branch: "fix/upload-retry",
      prs: [
        { number: 57, url: "https://github.com/acme/api/pull/57", repo: "acme/api", branch: "", state: "" },
        { number: 42, url: "https://github.com/acme/api/pull/42", repo: "acme/api", branch: "", state: "" },
      ],
    });
  });
});

describe("codexGit / prLine", () => {
  it("has a branch or nothing", () => {
    expect(codexGit("codex/cover-art")).toEqual({ branch: "codex/cover-art", prs: [] });
    expect(codexGit(null)).toBeUndefined();
    expect(codexGit("")).toBeUndefined();
  });

  it("writes a pull request as its number with whatever else is known", () => {
    expect(prLine({ number: 380, url: "u", repo: "a/b", branch: "fix/x", state: "open" })).toBe("#380 fix/x open");
    expect(prLine({ number: 42, url: "u", repo: "a/b", branch: "", state: "" })).toBe("#42");
  });
});
