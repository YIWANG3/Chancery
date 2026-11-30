// Which branch and which pull requests a session belongs to, as its own app records them. Nothing here asks git or
// GitHub: a session in a shared checkout was on whatever branch it was on then, and only its app wrote that down.
//
// Sources (none is a documented format; anything that does not look as expected is left out):
//   Claude Desktop  the session's index entry (claude-code-sessions/…/local_*.json)
//                     prs             every pull request the app tied to the session: prNumber, url, repo, branch,
//                                     state (OPEN / MERGED / CLOSED). `onlySeen` marks one the session merely looked
//                                     at; those are not its own and are left out.
//                     prNumber, prUrl, prRepository, prState   the same for one pull request, in entries written
//                                     before `prs` existed
//                     workedBranches  the branches the session committed on, in the order it first did
//                     writtenBranches the same, each as "<repository root>\0<branch>"
//                     branch          the branch of the worktree the app made for the session
//   Claude Code     the transcript: every conversation line carries `gitBranch` ("HEAD" when detached), and a
//                     `pr-link` line (prNumber, prUrl, prRepository) is written when the session opens or is
//                     bound to a pull request. It says nothing about the pull request's state.
//   Codex           threads.git_branch in state_5.sqlite (read in overview.ts)

export type PrState = "open" | "merged" | "closed" | "";

export interface SessionPr {
  number: number;
  url: string;
  /** `owner/name`. */
  repo: string;
  /** The pull request's head branch; empty when the source does not say. */
  branch: string;
  /** As the session's app last saw it; empty when the source does not say. Nothing here refreshes it. */
  state: PrState;
}

export interface SessionGit {
  /** The branch the session last worked on; empty when only pull requests are known. */
  branch: string;
  /** Open ones first, then the newest first. */
  prs: SessionPr[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const PR_STATES: Record<string, PrState> = { OPEN: "open", MERGED: "merged", CLOSED: "closed" };

/** A branch name worth showing: a detached checkout reads as "HEAD", which names nothing. */
const named = (v: unknown): string => {
  const s = str(v).trim();
  return s && s !== "HEAD" ? s : "";
};

const lastNamed = (list: unknown, pick: (v: unknown) => string = named): string => {
  if (!Array.isArray(list)) return "";
  for (let i = list.length - 1; i >= 0; i--) {
    const s = pick(list[i]);
    if (s) return s;
  }
  return "";
};

function prOf(number: unknown, url: unknown, repo: unknown, branch: unknown, state: unknown): SessionPr | null {
  if (typeof number !== "number" || !Number.isInteger(number) || number <= 0 || !/^https?:\/\//.test(str(url))) return null;
  return { number, url: str(url), repo: str(repo), branch: named(branch), state: PR_STATES[str(state).toUpperCase()] ?? "" };
}

/** Open pull requests first (they are the ones still to be dealt with), then by number, newest first. */
export function sortPrs(prs: SessionPr[]): SessionPr[] {
  const seen = new Set<string>();
  const unique = prs.filter((p) => !seen.has(p.url) && Boolean(seen.add(p.url)));
  return unique.sort((a, b) => Number(b.state === "open") - Number(a.state === "open") || b.number - a.number);
}

const orNothing = (branch: string, prs: SessionPr[]): SessionGit | undefined => (branch || prs.length ? { branch, prs: sortPrs(prs) } : undefined);

/** What a Claude Desktop index entry says about the session's branch and pull requests. */
export function desktopGit(entry: Record<string, unknown>): SessionGit | undefined {
  const prs: SessionPr[] = [];
  for (const p of Array.isArray(entry.prs) ? entry.prs : []) {
    if (!isRecord(p) || p.onlySeen === true) continue;
    const pr = prOf(p.prNumber, p.url, p.repo, p.branch, p.state);
    if (pr) prs.push(pr);
  }
  if (!prs.length) {
    const pr = prOf(entry.prNumber, entry.prUrl, entry.prRepository, "", entry.prState);
    if (pr) prs.push(pr);
  }
  const sorted = sortPrs(prs);
  // A pull request still open is what the session is on; otherwise the branch it most recently began to commit
  // on, and failing that the one its worktree was made with.
  const branch =
    sorted.find((p) => p.state === "open" && p.branch)?.branch ||
    lastNamed(entry.workedBranches) ||
    lastNamed(entry.writtenBranches, (v) => named(str(v).split("\0").pop())) ||
    named(entry.branch);
  return orNothing(branch, sorted);
}

/**
 * What a stretch of a Claude Code transcript says: the branch on its last conversation line and the pull requests
 * linked in it. Given the tail of a file, the branch is the current one; pull requests linked before the stretch
 * began are not seen.
 */
export function transcriptGit(text: string): SessionGit | undefined {
  let branch = "";
  for (const m of text.matchAll(/"gitBranch":"([^"\\]+)"/g)) branch = named(m[1]) || branch;
  const prs: SessionPr[] = [];
  let from = 0;
  for (let at = text.indexOf('{"type":"pr-link"', from); at >= 0; at = text.indexOf('{"type":"pr-link"', from)) {
    const end = text.indexOf("\n", at);
    from = end < 0 ? text.length : end + 1;
    try {
      const line: unknown = JSON.parse(text.slice(at, from).trim());
      const pr = isRecord(line) ? prOf(line.prNumber, line.prUrl, line.prRepository, "", "") : null;
      if (pr) prs.push(pr);
    } catch {
      // a line cut off at the edge of the stretch
    }
  }
  return orNothing(branch, prs);
}

/** A Codex thread's branch, as its `git_branch` column has it. */
export const codexGit = (branch: unknown): SessionGit | undefined => orNothing(named(branch), []);

/** How a pull request is written in text: `#12`, with its branch and state when they are known. */
export const prLine = (p: SessionPr): string => [`#${p.number}`, p.branch, p.state].filter(Boolean).join(" ");
