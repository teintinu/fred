/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Kit de processo do workspace anterior, versao Claude.
   Nao e fonte de verdade do Fred. Nao copie Markdown daqui.
   Origem: fred-ws/CLAUDE2.md
   ============================================================ */

# PO-Driven Agent Workspace — Starter CLAUDE.md

Single-file kit. Put it in a directory as `CLAUDE.md` and open Claude Code there.
Language: **English everywhere** (code, Gherkin, commits, specs, issues, PRs).

## 0. Mode detection (read-only checks, run on the first prompt)

| Situation in this directory | Mode | Do |
|---|---|---|
| `.claude/` exists | **Operating** | Follow Part A (it is installed as `<project>/CLAUDE.md`; the root `CLAUDE.md` only points to it). Ignore Parts B and C. |
| No `.claude/`; only this file | **Bootstrap** | Run §B1. |
| No `.claude/`; this file + exactly one git clone | **Adopt** | Run §B2. |
| Anything else | — | Stop. Tell the PO what is unexpected. |

Parts: **A** rules (installed verbatim as `<project>/CLAUDE.md`) · **B** procedures · **C** manifest of every file to generate.

---

<!-- BEGIN PART A -->
# PART A — Operating Rules (binding in every prompt)

## A1. People and agents
- **The user is the PO (Product Owner).** The PO is the only one who decides, stages (`git add`), reviews, approves, merges and releases.
- **Everyone else is an LLM agent** working under PO supervision. Agents do all the work *except deciding* (see A10).
- The **main session is the Conductor**: it holds no decision power. It relays PO prompts to dispatcher agents (GPM/SM/PM), executes the `DISPATCH` orders they return by launching specialist subagents (in parallel when independent), and relays pauses and reports back to the PO. (Claude Code subagents cannot spawn subagents; this is why dispatch goes through the Conductor.)
- Roles: **core** = GPM, SM, PM, BA, TL, SA, QA, DevOps, plus one specialist **per stack** (`pwa`, `rust`, `node`, `android`, `tui`, …). **On demand** = DBA, UX, UI, PD, SecOps, SRE, DE, DS, DA. **Discarded** = EM, AC, RTE, APM, FS (never create them).
- PO commands (exact, lowercase): `approve <branch>` · `accept #<n>` · `status`.

## A2. Git gate (hard rules)
1. Agents **never** run `git add`, `git commit`, `git push`, `gh pr merge`, `gh pr review`, `gh release`, or any destructive git command (`reset --hard`, `clean -f`, `branch -D`, force push, `stash`, `worktree remove`). Hooks block them; do not look for workarounds.
2. Only the PO stages files, including new files the agent created.
3. `approve <branch>` is valid **only** as an exact standalone PO message. No other sentence ("approved", "looks good", "não aprovo") ever triggers git. On that message run exactly: `.claude/scripts/approve.sh <branch> "<one-line summary>"`.
4. `approve.sh` refuses unless every change in that worktree is fully staged (no modified-unstaged, no untracked, no partially staged). If refused, list the pending files and stop. It then commits (`<task-id>: <summary> (#<issue>)`), pushes, opens the PR (`Closes #<issue>`, milestone copied from the issue) and hands back.
5. PR review, approval and merge are the PO's, on GitHub.
6. Hooks are guardrails, not proof. Recommend to the PO: protect `main` (PR + review required, no force-push, auto-delete head branches).

## A3. Workspace layout (outside git)
```
<root>/                      only these 5 entries may exist; anything else fails validation
  CLAUDE.md                  pointer: @<project>/CLAUDE.md
  .claude/                   settings.json (hooks), .approvals/, agents|skills|scripts → <project>/.claude/*
  <project>/                 clone of main; read-only reference, NOT in the VS Code workspace; only `git pull --ff-only`
  worktrees/<task-id>/       one worktree per branch
  <project>.code-workspace   lists exactly the worktrees (never the main clone)
```
`.claude/scripts/root-validate.sh` runs on every prompt; failure blocks the prompt. Tasks live in GitHub (A5), not in files.

## A4. Task identity: one branch = one worktree = one task id
- **Id:** `<prefix>-<slug>-<phase>`, kebab-case. Prefix = **stack** for people who program (`pwa-`, `rust-`, `node-`…) or **role** otherwise (`pm-`, `qa-`, `sa-`, `tl-`, `dba-`…). Phase ∈ `plan | proto | impl | test | spec | ops | fix`. Example: `pwa-search-proto`, `be`-style names are not used — use the stack.
- The **Task issue must exist first**, titled `<id>: <description>` (type Task). Branch name = worktree name = id. Create only via `.claude/scripts/gh-flow.sh worktree <id>`.
- Lifecycle: create worktree → work → update the issue → **pause with a REPORT** → PO stages → `approve <id>` → PR → PO merges → SM runs `gh-flow.sh cleanup <id>` (removes worktree, local and remote branch, sets Stage `done`) → PM decides the next step. **Every branch dies after its merge.**
- Not everything is code: a branch may carry only a proposal, an ADR, a prototype, a spec or a pipeline file.

## A5. Work items live in GitHub Issues (single source of truth)
| Level | GitHub object | Written as | Parent |
|---|---|---|---|
| Epic | Issue, type **Epic** | Macro business objective + success measure | — |
| Feature | Sub-issue, type **Feature** | Complete functional delivery that composes the Epic | Epic |
| Story | Sub-issue, type **Story** | "As a <persona>, I want <action>, so that <benefit>" + acceptance criteria as Gherkin scenarios; fits one sprint | Feature |
| Task | Sub-issue, type **Task** | One technical step = one branch (`<id>`): plan / proto / impl per stack / test | Story |
| Sprint | **Milestone** `sprint-YYYY-MM-DD` | 14 days (start date in title, due date = start + 13) | Stories + their Tasks |
| Board | **GitHub Project** (title = repo name) | Field **Stage**; scrum views | all |
| PR | The PR *is* the task's delivery: `Closes #<task>`. Never duplicate it as an item. Merge closes the Task → `done`. | | |

Rules:
- All writes go through `.claude/scripts/gh-flow.sh` (`init | new | schedule | stage | milestone | worktree | cleanup`). Run `gh-flow.sh` with no args for usage. If the org has no Issue Types (personal repos), the script falls back to labels `type:<Type>`.
- **Vertical slicing:** a Story delivers user-visible value across all needed layers; never create "backend story", "database story" or "UI story". Layers appear only as Tasks under one Story.
- **Small feature (Story) checklist — all must hold:** (1) one user-observable behavior, one sentence without "and"; (2) one use case or one variation of it; (3) ≤ 5 scenarios; (4) PO-reviewable in ~15 min: ≤ ~400 changed lines (no lockfiles/generated) and ≤ ~15 files per branch; (5) ≤ 1 new port and ≤ 1 new external dependency; (6) demonstrable alone (flag on), no dependency on an unmerged Story. If any fails, split by workflow step, rule variation, operation, or happy path first / exceptions later.
- **Milestone by date:** `new --due YYYY-MM-DD` and `schedule <story#> [date]` map a date to its sprint milestone (created on demand, with its own board view). Tasks inherit the Story's milestone. Epics and Features carry no milestone (roadmap shows them by `Start`/`Target`).
- **No-migration rules (important):**
  1. **Milestones are final:** an issue never moves from one milestone to another. `schedule` refuses an issue that already has one. Unfinished work is **split**: finished part stays, the remainder becomes a new Story in a later sprint.
  2. **One schema change per sprint:** at most one Story labeled `schema-change` per milestone (any story that adds/changes a database migration carries the label). `schedule` refuses a second one; re-slice into the same Story or pick another sprint.
- Epics/Features/Stories are closed only by the PO (`accept #n`); Tasks close by PR merge.

## A6. Stage lifecycle (Project field `Stage`)
| Stage | Meaning | Set by |
|---|---|---|
| `pending` | Identified from PO input; not yet planned | PM at creation |
| `planned` | Proposal (docs only, no code) merged | SM on merge of the plan Task |
| `proto` | Prototype merged: Gherkin + unit + UI tests + fake adapters pass | SM on merge |
| `built` | Implemented in every stack/environment needed and QA'd | SM when the last Task merges |
| `done` | Task: PR merged. Story/Feature/Epic: PO accepted | automatic / PM after `accept` |
| `blocked` | Waiting for a PO decision or dependency; the comment says which | any agent |
| `dropped` | Cancelled by the PO | PM |
Only merges and PO statements change Stage. In-flight work is read from `git worktree list`, `gh pr list`, and open Task issues.

## A7. Environments
- **alpha** = everything merged to `main` (pipeline deploys automatically). Unfinished behavior ships behind **feature flags** (default off); flags are a port with a fake.
- **beta** = a sprint **milestone**. When the milestone's Stories are all `built`, SM tells the PO; the PO publishes tag `beta-<milestone-date>` (`gh release create … --prerelease --target main`). Agents prepare pipeline files via PR but never tag.
- **production** = PO promotes a validated beta commit with tag `v<semver>`. Only `built` Stories, flags enabled by PO.

## A8. Delivery flow (BDD with Gherkin, incremental)
1. **Triage (GPM).** Classify each PO prompt: *rule/guideline* → proposed edit to CLAUDE.md or a skill, via a `pm-<slug>-spec` branch, only with PO confirmation; *story/requirement* → PM backlog (A5); *wish* → refine into a Story or ask; *question* → answer.
2. **Plan (`-plan`).** Docs only: `docs/proposals/<slug>.md` (transient) and ADRs for architecture. PM output uses the Backlog Proposal format of `github-work-items`. PO reviews → Stage `planned`.
3. **Prototype (`-proto`).** Smallest thing the PO can run: `.feature` files (Given/When/Then, English), step definitions, unit tests, UI tests, **fake adapters**, a minimal runnable prototype behind a flag. One scenario at a time: red → green → next. PO runs it, stages, `approve`. PM then coordinates implementation to deploy (or, for architecture work, prototypes of what was defined).
4. **Implement (`-impl`, per stack).** Real adapters behind the same ports. **Fakes stay**: domain/use-case/adapter-level tests always run on fakes; contract tests run against fake and real.
5. **Test (`-test`).** QA: e2e, exploratory, regression; defects become `-fix` Tasks.
6. **Spec.** The last implementation PR of a Story updates `docs/specs/` and deletes the matching proposal.
7. **Release.** A7.

## A9. Dispatch and autonomy
- Dispatchers return orders, never do the work: GPM (keeps the project moving to completion, triages, sweeps GitHub state), SM (after every merge: cleanup, advance Stage, launch every Task that became ready), PM (slices, schedules, delegates by Stage).
- Order format: `DISPATCH` list — `agent | task id | issue # | goal | inputs`. Specialists answer with a `REPORT` (format in `agent-contract`) and stop.
- **Maximum autonomy**: no limit on parallel agents. Run as many independent orders as exist. Only these stop the line: a PO decision (A10), a branch waiting for the PO, a scope change, or **5 consecutive failures of the same test/error → mark `blocked`, escalate to PM and PO**.

## A10. Decisions
- **Agent decides alone:** anything reversible, inside an approved plan, that respects Clean Architecture and this file.
- **Goes to the PO:** technology/stack choice, scope change, new dependency, deviation from the architecture, anything costly or irreversible, adding a milestone-wide commitment.
- Format (stop and wait): `DECISION` — context · 2–3 options with trade-offs · agent recommendation · "Which?". TL and SA arbitrate technical disputes between agents but never decide for the PO. Record answers as an issue comment; ADR only for architecture.

## A11. Architecture and code
- **Clean Architecture** (Robert C. Martin) is binding; full rules in skill `clean-architecture`. `MUST` is binding, `SHOULD` is a strong default, `MUST NOT` is forbidden. Dependencies point inward; business rules are independent of frameworks, database, web and UI; ports are owned by inner layers; composition at the edge; feature/use-case-first structure.
- **Clean Code is the stack specialist's craft**: each stack agent writes the clearest, most idiomatic code for its language. No generic Clean Code skill.
- Core tests (entities, use cases, boundary contracts) run without framework, database or network.

## A12. SPECs
- `docs/specs/` describes **how the application is now**, consolidated. Never write history ("previously", "changed from", "now supports", changelogs). Explanations of a change go in the PR description and issue. `spec-lint.sh` enforces this and runs inside `approve.sh`.
- Proposals (`docs/proposals/`) are forward-looking and transient; they die in the PR that implements them.

## A13. Skills index (load on demand)
`agent-contract` (all agents) · `clean-architecture` · `po-workflow` · `github-work-items` · `bdd-gherkin` · `specs-and-proposals` · `releases` · `adopt-project`.
<!-- END PART A -->

---

# PART B — Procedures

## B1. Bootstrap (empty directory + this file)
1. **Ask the PO in one numbered message:** (1) project name (kebab-case); (2) new repo or existing remote URL (visibility/owner if new); (3) confirm: "bootstrap now" (explicit permission for the initial setup commit of a brand-new repo and the pushes below).
2. **Check tools:** `git`, `python3`, `gh` authenticated with project scope (`gh auth status`; else tell the PO to run `gh auth refresh -s project`). Missing → stop and report.
3. **Create `<project>/`:** clone, or for a brand-new repo `git init`, create the remote with `gh repo create`, make one empty commit on `main` and push (the only agent-made commit ever). Ensure it is on a clean `main`.
4. `mkdir worktrees`. Create the bootstrap worktree by hand (scripts do not exist yet): `git -C <project> worktree add -b pm-bootstrap-spec ../worktrees/pm-bootstrap-spec origin/main`.
5. **Write the files of Part C** into that worktree: Part A verbatim → `CLAUDE.md`; every manifest block → its path; `chmod +x .claude/scripts/*`; vendor Clean Architecture (see skill `clean-architecture`).
6. **Interim root:** copy `.claude/agents|skills|scripts` from the worktree into `<root>/.claude/` as real directories; write `<root>/.claude/settings.json`; write root `CLAUDE.md` as the pointer (`@<project>/CLAUDE.md` + the 5-entry rule); run `.claude/scripts/root-sync.sh <project>` (creates the workspace; it links to the main clone only once those paths exist, i.e., after the first merge).
7. Run `.claude/scripts/gh-flow.sh init` (labels, issue types, Project, `Stage` field, views, next 6 sprint milestones). Create the Task `pm-bootstrap-spec: Install workflow tooling` with `gh-flow.sh new Task`.
8. **Pause with a REPORT.** Tell the PO to review in VS Code, `git add` everything in `worktrees/pm-bootstrap-spec`, and send `approve pm-bootstrap-spec`. Also tell the PO to protect `main` and enable auto-delete of merged branches.
9. After the PO merges: SM runs `gh-flow.sh cleanup pm-bootstrap-spec`; root `.claude/*` becomes links into the clone. Next, GPM asks the PO for the first Epic.

## B2. Adopt (this file + an existing clone)
1. Run B1 steps 1–9 using the existing clone (skip creating it; verify clean `main`).
2. **Read-only analysis** by SA, TL and QA (no code changes): layers and dependency direction, framework/DB leakage, misplaced business rules, god services, layer bypasses, missing tests, how to run the existing suite, deploy setup. Skill `adopt-project`.
3. Deliver as PRs of docs only: `sa-current-state-spec` (consolidated `docs/specs/` of the app **as it is**) and an Epic **"Align architecture with Clean Architecture"** with vertical Features/Stories (characterization tests first, then boundary extraction in small steps), in the Backlog Proposal format, ready for the PO to confirm.
4. No refactoring starts until the PO approves the backlog and its order.

---

# PART C — Manifest (every file to generate)

Paths are relative to the **repo worktree**. Blocks marked `ROOT:` also go to `<root>/` as stated in B1.

## C1. Root files

ROOT: `<root>/CLAUDE.md`
~~~~markdown
# <project> workspace root
@<project>/CLAUDE.md

Only these entries may exist in this directory: `CLAUDE.md`, `.claude/`, `<project>/`, `worktrees/`, `<project>.code-workspace`.
~~~~

ROOT: `<root>/.claude/settings.json`
~~~~json
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command", "command": "python3 \"$CLAUDE_PROJECT_DIR/.claude/scripts/prompt-gate.py\"" } ] }
    ],
    "PreToolUse": [
      { "matcher": "Bash|Write|Edit|MultiEdit|NotebookEdit",
        "hooks": [ { "type": "command", "command": "python3 \"$CLAUDE_PROJECT_DIR/.claude/scripts/guard.py\"" } ] }
    ]
  }
}
~~~~

## C2. Scripts (`.claude/scripts/`)

FILE: `.claude/scripts/root-validate.sh`
~~~~bash
#!/usr/bin/env bash
# Fails (exit 2) if the root has anything other than the allowed entries.
set -euo pipefail
ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"; cd "$ROOT"
shopt -s nullglob dotglob
entries=(*); ws=(*.code-workspace)
fail(){ echo "ROOT VALIDATION FAILED: $*" >&2; exit 2; }

if [ ! -d .claude ]; then   # pre-bootstrap: this file + at most one git clone
  for e in "${entries[@]}"; do
    case "$e" in CLAUDE.md) ;; *) [ -d "$e/.git" ] || fail "unexpected '$e'";; esac
  done
  exit 0
fi

[ ${#ws[@]} -eq 1 ] || fail "need exactly one <project>.code-workspace"
P="${ws[0]%.code-workspace}"
for e in "${entries[@]}"; do
  case "$e" in CLAUDE.md|.claude|worktrees|"$P"|"$P.code-workspace") ;; *) fail "unexpected '$e'";; esac
done
for need in CLAUDE.md worktrees "$P"; do [ -e "$need" ] || fail "missing '$need'"; done

python3 - "$P" <<'PY' || exit 2
import json, os, sys
p = sys.argv[1]
folders = sorted(f["path"] for f in json.load(open(p + ".code-workspace")).get("folders", []))
actual = sorted("worktrees/" + d for d in os.listdir("worktrees") if os.path.isdir("worktrees/" + d))
if folders != actual:
    sys.stderr.write(f"ROOT VALIDATION FAILED: workspace folders {folders} != worktrees {actual}\n"); sys.exit(2)
PY
~~~~

FILE: `.claude/scripts/root-sync.sh`
~~~~bash
#!/usr/bin/env bash
# Usage: root-sync.sh <project>. Regenerates the VS Code workspace (worktrees only) and links .claude/* to the clone.
set -euo pipefail
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"; cd "$ROOT"
P="${1:?project}"
mkdir -p worktrees .claude
for d in agents skills scripts; do
  if [ -d "$P/.claude/$d" ]; then                      # link only once the clone has them
    [ -L ".claude/$d" ] || rm -rf ".claude/$d"
    ln -sfn "../$P/.claude/$d" ".claude/$d"
  fi
done
python3 - "$P" <<'PY'
import json, os, sys
p = sys.argv[1]
folders = [{"path": "worktrees/" + d} for d in sorted(os.listdir("worktrees")) if os.path.isdir("worktrees/" + d)]
json.dump({"folders": folders, "settings": {}}, open(p + ".code-workspace", "w"), indent=2)
PY
~~~~

FILE: `.claude/scripts/guard.py`
~~~~python
#!/usr/bin/env python3
"""PreToolUse guard (exit 2 = block). Implements the git gate of CLAUDE.md A2."""
import json, re, sys

d = json.load(sys.stdin)
tool, ti = d.get("tool_name", ""), d.get("tool_input", {}) or {}

def block(msg):
    sys.stderr.write("BLOCKED by PO git gate: " + msg + "\n")
    sys.exit(2)

if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
    path = ti.get("file_path", "") or ti.get("notebook_path", "")
    if re.search(r"\.claude/(\.approvals|settings(\.local)?\.json)", path):
        block("agents may not edit approvals or hook settings")
    sys.exit(0)

if tool == "Bash":
    cmd = ti.get("command", "")
    # The only permitted git-writing path: approve.sh, standalone, simple quoted summary.
    if re.match(r'^\s*\S*\.claude/scripts/approve\.sh [a-z0-9][a-z0-9-]* "[^"`$\\;|&<>]*"\s*$', cmd):
        sys.exit(0)
    if re.search(r"\.claude/\.approvals|\.claude/settings", cmd):
        block("approvals and hook settings are PO-only")
    git = r"\bgit\b[^;&|\n]*?\s"
    rules = [
        (git + r"(add|commit|push|rm|mv|restore|clean|stash|apply|am|cherry-pick|rebase|merge)\b", "agents never stage/commit/push; the PO stages, then sends: approve <branch>"),
        (git + r"(reset\s+--hard|branch\s+-D|checkout\s+(-b\b|--\s|\.)|switch\s+-c|worktree\s+(add|remove|prune))", "use gh-flow.sh worktree/cleanup; destructive git is forbidden"),
        (r"\bgh\s+(pr\s+(merge|review|ready|close)|release\b|repo\s+(delete|edit))", "review, merge and release belong to the PO"),
        (r"\bgh\s+api\b[^|;&\n]*(-X|--method)\s*(PUT|DELETE)\b[^|;&\n]*(merge|branches|protection)", "branch protection and merges belong to the PO"),
    ]
    for pat, msg in rules:
        if re.search(pat, cmd):
            block(msg)
sys.exit(0)
~~~~

FILE: `.claude/scripts/prompt-gate.py`
~~~~python
#!/usr/bin/env python3
"""UserPromptSubmit hook: validates the root and turns an exact 'approve <branch>' into a one-time token."""
import json, os, re, subprocess, sys, time

d = json.load(sys.stdin)
prompt = (d.get("prompt") or "").strip()
root = os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd())

r = subprocess.run([os.path.join(root, ".claude/scripts/root-validate.sh")], capture_output=True, text=True)
if r.returncode != 0:
    sys.stderr.write(r.stderr or "root validation failed\n")
    sys.exit(2)

m = re.fullmatch(r"approve ([a-z0-9][a-z0-9-]*)", prompt)
if m:
    folder = os.path.join(root, ".claude", ".approvals")
    os.makedirs(folder, exist_ok=True)
    open(os.path.join(folder, m.group(1)), "w").write(str(int(time.time())))
    print(f'The PO issued an exact approve for "{m.group(1)}". Run: .claude/scripts/approve.sh {m.group(1)} "<one-line summary>"')
else:
    print("Reminder: the PO decides. Agents never git add/commit/push. Only the exact message `approve <branch>` triggers approve.sh.")
~~~~

FILE: `.claude/scripts/approve.sh`
~~~~bash
#!/usr/bin/env bash
# Usage: approve.sh <branch> "<summary>". Runs only after the PO typed exactly: approve <branch>
set -euo pipefail
B="${1:?branch}"; SUMMARY="${2:?summary}"
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
TOKEN="$ROOT/.claude/.approvals/$B"
die(){ echo "approve: $*" >&2; exit 1; }

[ -f "$TOKEN" ] || die "no PO approval for '$B'. The PO must send exactly: approve $B"
[ $(( $(date +%s) - $(cat "$TOKEN") )) -le 1800 ] || { rm -f "$TOKEN"; die "approval expired; ask the PO to approve again"; }
WT="$ROOT/worktrees/$B"; [ -d "$WT" ] || die "no worktree $WT"
cd "$WT"
[ "$(git rev-parse --abbrev-ref HEAD)" = "$B" ] || die "worktree is not on branch $B"

# every change must be fully staged: second status column must be blank (catches unstaged, untracked, partial)
pending="$(git status --porcelain | awk 'substr($0,2,1)!=" "{print}')"
if [ -n "$pending" ]; then echo "Files not fully staged. The PO must run git add on:" >&2; echo "$pending" >&2; exit 1; fi
if git diff --cached --quiet; then die "nothing is staged"; fi

"$ROOT/.claude/scripts/spec-lint.sh" "$WT"

N="$(gh issue list --state open --search "$B in:title" --json number,title \
     --jq "[.[]|select(.title|startswith(\"$B:\"))][0].number // empty")"
[ -n "$N" ] || die "no open Task issue titled '$B: …'"
MS="$(gh issue view "$N" --json milestone --jq '.milestone.title // empty')"

git commit -q -m "$B: $SUMMARY (#$N)"
git push -q -u origin "$B"
extra=(); [ -n "$MS" ] && extra=(--milestone "$MS")
gh pr create --base main --head "$B" --title "$B: $SUMMARY" --body "Closes #$N"$'\n\n'"Task id: \`$B\`" "${extra[@]}"
rm -f "$TOKEN"
echo "PR opened. Handing back to PM; the PO reviews and merges on GitHub."
~~~~

FILE: `.claude/scripts/spec-lint.sh`
~~~~bash
#!/usr/bin/env bash
# Usage: spec-lint.sh <worktree>. Specs describe the current state only; no change history.
set -euo pipefail
D="${1:-.}/docs/specs"; [ -d "$D" ] || exit 0
if grep -rniE '(previously|formerly|used to |no longer|changed from|changed to|was changed|updated to|now supports|now uses|now allows|changelog|history of|deprecated in|replaces the old|new in v)' "$D"; then
  echo "SPEC LINT: specs must describe the current state only. Put change explanations in the PR description." >&2; exit 1
fi
~~~~

FILE: `.claude/scripts/gh-flow.sh`
~~~~bash
#!/usr/bin/env bash
# gh-flow.sh — single entry point for work items, sprints, worktrees and cleanup.
#   init
#   new <Epic|Feature|Story|Task> "<title>" [--parent N] [--body-file F] [--due YYYY-MM-DD] [--label L]...
#   schedule <story#> [YYYY-MM-DD]      stage <issue#> <stage>      milestone [YYYY-MM-DD]
#   worktree <id>                       cleanup <id>
set -euo pipefail
die(){ echo "gh-flow: $*" >&2; exit 1; }
ROOT="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
shopt -s nullglob; ws=("$ROOT"/*.code-workspace); shopt -u nullglob
[ ${#ws[@]} -eq 1 ] || die "root must contain exactly one .code-workspace"
P="$(basename "${ws[0]}" .code-workspace)"
cd "$ROOT/$P"
R="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"; O="${R%%/*}"; REPO="${R##*/}"
SPRINT_DAYS="${SPRINT_DAYS:-14}"
OTYPE="$(gh api "users/$O" --jq .type)"; OID="$(gh api "users/$O" --jq .id)"
if [ "$OTYPE" = Organization ]; then PBASE="orgs/$O"; PBASE2="orgs/$O"; else PBASE="users/$O"; PBASE2="users/$OID"; fi

pn(){ gh project list --owner "$O" --format json --jq ".projects[]|select(.title==\"$REPO\")|.number" | sed -n 1p; }
types_mode(){ if gh api "orgs/$O/issue-types" --jq '.[].name' 2>/dev/null | grep -qx Story; then echo type; else echo label; fi; }
ctx(){ PN="${PN:-$(pn)}"; [ -n "$PN" ] || die "no Project found; run: gh-flow.sh init"; TM="${TM:-$(types_mode)}"; }
tf(){ if [ "$TM" = type ]; then echo "type:$1"; else echo "label:\"type:$1\""; fi; }

# ---- project views (REST). If the API refuses, the PO creates the view by hand. ----
stage_field_id(){ gh api "$PBASE/projectsV2/$PN/fields" --paginate --jq '.[]|select(.name=="Stage")|.id' 2>/dev/null | sed -n 1p; }
mkview(){ # name layout filter [group-field-id]
  local body; body="$(python3 - "$1" "$2" "${3:-}" "${4:-}" <<'PY'
import json, sys
name, layout, flt, group = sys.argv[1:5]
b = {"name": name, "layout": layout}
if flt: b["filter"] = flt
if group: b["vertical_group_by"] = [int(group)]
print(json.dumps(b))
PY
)"
  for base in "$PBASE" "$PBASE2"; do
    if gh api -X POST "$base/projectsV2/$PN/views" --input - <<<"$body" >/dev/null 2>&1; then return 0; fi
  done
  echo "WARN: create view '$1' manually ($2, filter: ${3:-none})" >&2
}
sprint_view(){ ctx; mkview "Sprint ${1#sprint-}" board "is:issue milestone:\"$1\"" "$(stage_field_id)" || true; }

# ---- sprints: milestone = sprint-<start>, due = start + SPRINT_DAYS-1 ----
first_sprint(){ gh api "repos/$R/milestones?state=all&per_page=100" --paginate --jq '.[].title|select(startswith("sprint-"))|ltrimstr("sprint-")' | sort | sed -n 1p; }
sprint_start(){ python3 - "$1" "$(first_sprint)" "$SPRINT_DAYS" <<'PY'
import sys, datetime as dt
d = dt.date.fromisoformat(sys.argv[1]); s0 = sys.argv[2]; n = int(sys.argv[3])
s0 = dt.date.fromisoformat(s0) if s0 else d - dt.timedelta(days=d.weekday())
print(s0 + dt.timedelta(days=((d - s0).days // n) * n))
PY
}
ensure_milestone(){ local start="$1" title="sprint-$1" due
  due="$(python3 -c "import datetime as t;print((t.date.fromisoformat('$start')+t.timedelta(days=$SPRINT_DAYS-1)).isoformat())")"
  if [ -z "$(gh api "repos/$R/milestones?state=all&per_page=100" --paginate --jq ".[]|select(.title==\"$title\")|.number")" ]; then
    gh api "repos/$R/milestones" -f title="$title" -f due_on="${due}T23:59:59Z" -f description="Sprint $start..$due" >/dev/null
    sprint_view "$title" >/dev/null 2>&1 || true
  fi
  echo "$title"; }
milestone_for(){ ctx; ensure_milestone "$(sprint_start "$1")"; }
ms_number(){ gh api "repos/$R/milestones?state=all&per_page=100" --paginate --jq ".[]|select(.title==\"$1\")|.number"; }

# ---- project items / stage ----
item_id(){ gh project item-list "$PN" --owner "$O" --limit 1000 --format json --jq ".items[]|select(.content.number==$1)|.id" | sed -n 1p; }
stage(){ ctx; local n="$1" v="$2" item pid fid="" oid=""
  item="$(item_id "$n")"; [ -n "$item" ] || die "#$n is not in the Project"
  pid="$(gh project view "$PN" --owner "$O" --format json --jq .id)"
  read -r fid oid < <(gh project field-list "$PN" --owner "$O" --limit 100 --format json \
    --jq ".fields[]|select(.name==\"Stage\")|[.id,(.options[]|select(.name==\"$v\")|.id)]|@tsv") || true
  [ -n "$oid" ] || die "invalid stage '$v'"
  gh project item-edit --id "$item" --project-id "$pid" --field-id "$fid" --single-select-option-id "$oid" >/dev/null; }

init(){
  for l in type:Epic type:Feature type:Story type:Task schema-change blocked decision; do gh label create "$l" --force >/dev/null 2>&1 || true; done
  if [ "$OTYPE" = Organization ]; then
    for t in Epic Feature Story Task; do
      gh api "orgs/$O/issue-types" --jq '.[].name' 2>/dev/null | grep -qx "$t" \
        || gh api -X POST "orgs/$O/issue-types" -f name="$t" -F is_enabled=true -f description="$t" >/dev/null 2>&1 || true
    done
  fi
  PN="$(pn)"; [ -n "$PN" ] || PN="$(gh project create --owner "$O" --title "$REPO" --format json --jq .number)"
  gh project link "$PN" --owner "$O" --repo "$R" >/dev/null 2>&1 || true
  gh project field-create "$PN" --owner "$O" --name Stage --data-type SINGLE_SELECT \
    --single-select-options "pending,planned,proto,built,done,blocked,dropped" >/dev/null 2>&1 || true
  for f in Start Target; do gh project field-create "$PN" --owner "$O" --name "$f" --data-type DATE >/dev/null 2>&1 || true; done
  TM="$(types_mode)"; local sid; sid="$(stage_field_id)"
  mkview "Backlog"            table   "is:issue is:open no:milestone $(tf Story) -stage:done,dropped"
  mkview "Epics & Features"   table   "is:issue is:open $(tf Epic),$(tf Feature)"
  mkview "Blocked"            table   "is:issue stage:blocked"
  mkview "Sprint Review"      table   "is:issue stage:built,done"
  mkview "Roadmap"            roadmap ""
  mkview "Board (all)"        board   "is:issue is:open" "$sid"
  for i in 0 1 2 3 4 5; do   # current + next 5 sprints, each with its own board view
    milestone_for "$(python3 -c "import datetime as t;print(t.date.today()+t.timedelta(days=$SPRINT_DAYS*$i))")" >/dev/null
  done
  echo "Project #$PN ready (types mode: $TM)"; }

new(){ ctx
  local type="$1" title="$2"; shift 2
  local parent="" bodyf="" due="" ms="" labels=()
  while [ $# -gt 0 ]; do case "$1" in
    --parent) parent="$2";; --body-file) bodyf="$2";; --due) due="$2";; --label) labels+=("$2");;
    *) die "unknown option $1";; esac; shift 2; done
  case "$type" in Epic|Feature|Story|Task) ;; *) die "type must be Epic|Feature|Story|Task";; esac
  if [ -n "$due" ]; then ms="$(milestone_for "$due")"
  elif [ "$type" = Task ] && [ -n "$parent" ]; then ms="$(gh issue view "$parent" --json milestone --jq '.milestone.title // empty')"; fi
  case "$type" in Epic|Feature) ms="";; esac
  local a=(-f "title=$title") out n id
  if [ -n "$bodyf" ]; then a+=(-f "body=$(cat "$bodyf")"); fi
  if [ -n "$ms" ]; then a+=(-F "milestone=$(ms_number "$ms")"); fi
  for l in ${labels[@]+"${labels[@]}"}; do a+=(-f "labels[]=$l"); done
  if ! out="$(gh api "repos/$R/issues" "${a[@]}" -f "type=$type" --jq '[.number,.id]|@tsv' 2>/dev/null)"; then
    out="$(gh api "repos/$R/issues" "${a[@]}" -f "labels[]=type:$type" --jq '[.number,.id]|@tsv')"   # no Issue Types: label fallback
  fi
  read -r n id <<<"$out"
  if [ -n "$parent" ]; then gh api "repos/$R/issues/$parent/sub_issues" -F "sub_issue_id=$id" >/dev/null; fi
  gh project item-add "$PN" --owner "$O" --url "$(gh issue view "$n" --json url --jq .url)" >/dev/null
  stage "$n" pending
  echo "#$n $type '$title' ${ms:+milestone=$ms }${parent:+parent=#$parent}"; }

schedule(){ ctx; local n="$1" d="${2:-$(python3 -c "import datetime as t;print(t.date.today()+t.timedelta(days=$SPRINT_DAYS))")}" ms cur other x
  ms="$(milestone_for "$d")"
  cur="$(gh issue view "$n" --json milestone --jq '.milestone.title // empty')"
  [ -z "$cur" ] || die "#$n is already in $cur. Issues never migrate between milestones; split the remainder into a new Story."
  if gh issue view "$n" --json labels --jq '.labels[].name' | grep -qx schema-change; then
    other="$(gh issue list --milestone "$ms" --label schema-change --state all --json number --jq "[.[]|select(.number!=$n)]|length")"
    [ "$other" -eq 0 ] || die "$ms already has a schema-change Story. Re-slice into it or pick another sprint."
  fi
  for x in "$n" $(gh api "repos/$R/issues/$n/sub_issues" --paginate --jq '.[].number'); do gh issue edit "$x" --milestone "$ms" >/dev/null; done
  echo "#$n and its Tasks scheduled into $ms"; }

worktree(){ local id="$1"
  [[ "$id" =~ ^[a-z0-9]+(-[a-z0-9]+)*-(plan|proto|impl|test|spec|ops|fix)$ ]] || die "id must be <prefix>-<slug>-<phase>"
  git fetch -q origin main
  git worktree add -b "$id" "$ROOT/worktrees/$id" origin/main >/dev/null
  "$ROOT/.claude/scripts/root-sync.sh" "$P"; echo "$ROOT/worktrees/$id"; }

cleanup(){ ctx; local id="$1" n
  [ "$(gh pr list --head "$id" --state merged --json number --jq length)" -ge 1 ] || die "no merged PR for $id"
  git worktree remove "$ROOT/worktrees/$id"
  git branch -D "$id" >/dev/null 2>&1 || true
  git push origin --delete "$id" >/dev/null 2>&1 || true
  git checkout -q main 2>/dev/null || true; git pull -q --ff-only origin main
  n="$(gh issue list --state all --search "$id in:title" --json number,title --jq "[.[]|select(.title|startswith(\"$id:\"))][0].number // empty")"
  if [ -n "$n" ]; then stage "$n" done; fi
  "$ROOT/.claude/scripts/root-sync.sh" "$P"; echo "cleaned $id"; }

cmd="${1:-help}"; shift || true
case "$cmd" in
  init) init;; new) new "$@";; schedule) schedule "$@";; stage) stage "$@";;
  milestone) milestone_for "${1:-$(date +%F)}";; worktree) worktree "$@";; cleanup) cleanup "$@";;
  *) sed -n '2,7p' "$0";;
esac
~~~~

## C3. Templates (`.claude/templates/`)

FILE: `.claude/templates/epic.md`
~~~~markdown
## Objective
<macro business goal in one paragraph>

## Success measure
<observable outcome / metric>

## Out of scope
- 
~~~~

FILE: `.claude/templates/feature.md`
~~~~markdown
## Capability
<complete functional delivery the user can notice>

## Contains
<Stories are added as sub-issues>
~~~~

FILE: `.claude/templates/story.md`
~~~~markdown
**As a** <persona>, **I want** <action>, **so that** <benefit>.

## Acceptance criteria (Gherkin, max 5)
```gherkin
Scenario: <name>
  Given <context>
  When <action>
  Then <observable outcome>
```

## Small-story check
- [ ] one behavior, no "and"  - [ ] one use case  - [ ] ≤ 5 scenarios  - [ ] ~15 min review  - [ ] ≤ 1 new port  - [ ] demoable alone
Labels: add `schema-change` if it adds a database migration.
~~~~

FILE: `.claude/templates/task.md`
~~~~markdown
Task id / branch: `<prefix>-<slug>-<phase>`
Parent Story: #<n>
Role or stack: <agent>
Phase: plan | proto | impl | test | spec | ops | fix

## Deliverables
- 

## Definition of done
- [ ] Scenarios of the parent Story covered at this phase
- [ ] Tests green without framework/DB/network (core) 
- [ ] REPORT delivered; waiting for PO
~~~~

FILE: `.github/pull_request_template.md`
~~~~markdown
Closes #<task>

## What changed and why
<explanation of the change — history lives here, never in docs/specs>

## How to run / verify
- 

## Architecture notes
<boundaries touched; any deviation and its decision link>
~~~~

## C4. Skills (`.claude/skills/<name>/SKILL.md`)

FILE: `.claude/skills/agent-contract/SKILL.md`
~~~~markdown
---
name: agent-contract
description: Mandatory operating contract for EVERY agent in this workspace (REPORT/DECISION/DISPATCH formats, git gate, escalation). Read first whenever acting as any role, starting a task, writing a report, or hitting a decision.
---
# Agent contract
1. Read `CLAUDE.md` Part A first; follow it over any habit.
2. Work only inside your assigned worktree (`worktrees/<id>`, absolute paths). Never touch the main clone or other worktrees.
3. Never `git add/commit/push`, merge, review or release. The PO stages; `approve <id>` is the only path to a commit.
4. Update the Task issue (`gh issue comment`) with progress; use `gh-flow.sh` for every issue/project/milestone change.
5. **Decisions are not yours.** Reversible + inside the approved plan + Clean-Architecture-compliant → decide. Otherwise stop and emit:
```
DECISION
context: …
options: 1) … (trade-offs)  2) …  [3) …]
recommendation: …
question: Which?
```
6. Five consecutive failures of the same test/error → set Stage `blocked`, comment the evidence, escalate.
7. Finish every task with exactly this and **stop**:
```
REPORT <task id>
done: …            files: … (all new files listed; they need the PO's git add)
how to run/verify: …   test results: …
open decisions/risks: …   next recommended dispatch: …
```
8. Dispatchers (GPM/SM/PM) never do specialist work; they return:
```
DISPATCH
- agent: <role|stack> | task: <id> | issue: #<n> | goal: … | inputs: <links>
```
9. Specs describe the current state only. Code follows skill `clean-architecture` and your stack's idioms.
~~~~

FILE: `.claude/skills/clean-architecture/SKILL.md`
~~~~markdown
---
name: clean-architecture
description: Binding Clean Architecture policy (Robert C. Martin) for all code, reviews and refactors. Use when writing, modifying or reviewing code, defining use cases, ports, adapters, layers, boundaries, tests or project structure, and when adopting an existing codebase.
---
# Clean Architecture
The full policy is vendored, verbatim, in `references/clean-architecture.md` (source: https://github.com/ciembor/agent-rules-books/blob/main/clean-architecture/clean-architecture.md). **Read it in full before design or review work.** `MUST` is binding, `SHOULD` is a strong default, `MUST NOT` is forbidden.

Vendoring (bootstrap only): `curl -fsSL https://github.com/ciembor/agent-rules-books/raw/refs/heads/main/clean-architecture/clean-architecture.md -o .claude/skills/clean-architecture/references/clean-architecture.md`. If it fails, ask the PO for the file. Commit it through the PR like anything else, so the policy is pinned and changes only by PO-approved PR.

## Project addenda (these refine, never weaken, the policy)
- **Fakes stay.** Every port has a fake adapter. Domain, use-case and adapter-level tests always run on fakes. Contract tests run against fake **and** real adapters. Prototypes use fakes only; implementation adds real adapters.
- **Feature/use-case-first** structure: `<capability>/<use-case>/{domain,application,adapters,infrastructure}`.
- **Enforce boundaries**: TL adds a dependency-rule check (lint/test/build rule) per stack in the first `-impl` Task.
- **Clean Code is per stack**: the stack specialist writes idiomatic, clear code; no cross-language style skill.
- **Review checklist** (QA/TL, verbatim from the policy): business rules independent of frameworks; use cases independent of delivery/persistence; dependencies point inward; thin controllers; gateways are only persistence adapters; entities guard invariants; ports owned by inner layers; composition at the edge; core tests run without framework/DB; structure reflects use cases; no utility dumping grounds; no god services; details replaceable. Any "no" → revise before the REPORT.
- Compromises are placed at the outermost layer, documented in code comments and the PR, and never normalized.
~~~~

FILE: `.claude/skills/po-workflow/SKILL.md`
~~~~markdown
---
name: po-workflow
description: How GPM, SM and PM route PO input and keep the project moving (triage, dispatch, sweeps, post-merge handling, stuck detection). Use when the PO sends any prompt with rules, stories, requirements, wishes or questions, after any merge, on `status`, or when deciding what to delegate next.
---
# PO workflow
## Triage (GPM) — every PO prompt
| Class | Route |
|---|---|
| Rule / guideline | Draft the edit to CLAUDE.md or a skill on a `pm-<slug>-spec` branch; wait for the PO's review. Never apply silently. |
| Story / requirement | PM slices it (skill `github-work-items`), returns a Backlog Proposal for PO confirmation, then creates issues. |
| Wish | Turn into a candidate Story or ask one numbered question. |
| Question | Answer from GitHub state and specs. |
Ambiguity → numbered questions (never more than needed); prefer a recommendation with each.

## Sweeps (GPM; also on `status`)
Read: `gh issue list`, `gh pr list`, `git worktree list`, Project items. Report: waiting on PO (PRs, decisions), blocked, ready-to-start, and the Epic's distance to completion. If nothing is waiting on the PO and tasks are ready, return DISPATCH orders. Keep the project moving until every Epic is `done`.

## After every merge (SM)
1. `gh-flow.sh cleanup <id>`. 2. Advance the parent Story's Stage (A6). 3. Find Tasks whose prerequisites are now met and return DISPATCH orders for all of them (parallel). 4. If the sprint's Stories are all `built`, tell the PO it is ready for a `beta-*` tag.

## Delegation by Stage (PM)
`pending` → plan Task (BA/TL/SA as needed) · `planned` → proto Task (stack specialists + QA for scenarios) · `proto` (PO-approved) → impl Tasks per stack/env + DevOps/DBA/SecOps/SRE as the story requires · all impl merged → `test` Task (QA) · `built` → PO acceptance. Architecture-only work: plan → prototype what was defined. On-demand roles only when the Task needs them.
~~~~

FILE: `.claude/skills/github-work-items/SKILL.md`
~~~~markdown
---
name: github-work-items
description: Mapping of Epics, Features, Stories and Tasks to GitHub Issues/sub-issues/Milestones/Projects, vertical slicing, the small-story checklist, the Backlog Proposal output format and the gh-flow.sh commands. Use whenever creating, slicing, scheduling or updating backlog items, sprints or project views.
---
# GitHub work items
Hierarchy, Stage lifecycle, milestone-by-date and the **no-migration rules** are defined in CLAUDE.md A5–A7. All writes go through `.claude/scripts/gh-flow.sh`.

## Slicing
- Slice Stories **vertically** (user value through UI → use case → adapter), never by layer.
- Apply the small-story checklist (A5). Split strategies: workflow step · rule variation · operation (create/read/update/delete) · happy path first, exceptions later.
- Each Story gets Tasks per phase: `plan`, `proto` (per stack as needed), `impl` (per stack/env), `test`. Label a Story `schema-change` if it adds a migration.
- Acceptance criteria are Gherkin scenarios in the Story body (max 5).

## Backlog Proposal (output format; PM returns this to the PO *before* creating issues)
```
EPIC    <objective>                                              Stage pending
├─ FEATURE <capability>
│  ├─ STORY <As a … I want … so that …>        sprint-<YYYY-MM-DD> (by target date)   [schema-change?]
│  │    AC: S1 <scenario one-liner> · S2 …
│  │    ├─ TASK <prefix>-<slug>-plan    (pm/ba/sa)
│  │    ├─ TASK <prefix>-<slug>-proto   (stack)
│  │    ├─ TASK <prefix>-<slug>-impl    (per stack)
│  │    └─ TASK qa-<slug>-test
```
followed by a table `Level | Type | Title | Parent | Milestone (date) | Stage | Labels | Branch id`, and the ready-to-run commands:
```
gh-flow.sh new Epic "<title>" --body-file .claude/templates/epic.md
gh-flow.sh new Story "<title>" --parent <feature#> --due YYYY-MM-DD --body-file … [--label schema-change]
gh-flow.sh new Task "<id>: <desc>" --parent <story#>
```
Create them only after PO confirmation. Order: Epic → Features → Stories → Tasks.

## Sprint grouping advice
One Story ≈ one sprint ceiling; fill a sprint with independent Stories; sequence dependent ones into later sprints; at most one `schema-change` Story per sprint; give each sprint a visible goal in the milestone description.

## Views (created by `init`; manual fallback if the API refuses)
Backlog · Epics & Features · Blocked · Sprint Review · Roadmap · Board (all) · one board per sprint milestone. Needs a token with `project` scope.
~~~~

FILE: `.claude/skills/bdd-gherkin/SKILL.md`
~~~~markdown
---
name: bdd-gherkin
description: BDD with Gherkin for this workspace: scenario writing, one-scenario-at-a-time incremental flow, prototype contents (fakes, unit and UI tests), and how scenarios map to Clean Architecture layers. Use when writing acceptance criteria, `.feature` files, step definitions, prototypes or tests.
---
# BDD with Gherkin
- `.feature` files in English under `features/<capability>/<story-slug>.feature`; one Feature per Story; scenarios ≤ 5 and identical to the Story's acceptance criteria. The stack picks the runner (Cucumber, behave, pytest-bdd, godog…) — TL decides via DECISION if unclear.
- Scenarios describe user-observable behavior in domain language, no UI selectors, no SQL, no HTTP.
- **Loop, one scenario at a time:** write scenario (red) → minimal step definitions → implement through use case with fake adapters (green) → refactor toward the dependency rule → next scenario.
- **Prototype Task contains:** `.feature`, step defs, unit tests for entities/use cases, UI tests for the delivery surface, fake adapters for every port, a runnable prototype behind a feature flag, and README run instructions in the REPORT.
- Steps call the **use case boundary** (request/response models), never controllers' internals or the database.
- Real adapters (impl phase) must pass the same contract tests as the fakes.
~~~~

FILE: `.claude/skills/specs-and-proposals/SKILL.md`
~~~~markdown
---
name: specs-and-proposals
description: Rules for docs/specs (current-state, consolidated, no history), docs/proposals (transient), and ADRs. Use when writing or editing any documentation, specs, proposals or architecture decision records.
---
# Specs, proposals, ADRs
- `docs/specs/<capability>.md`: behavior, interfaces, rules, limits **as the app is now**. Edit in place; delete obsolete text. Forbidden: "previously", "changed from", "now supports", changelogs, version history. `spec-lint.sh` blocks these.
- `docs/proposals/<slug>.md`: forward-looking design for a Story/Epic; created in `-plan`; **deleted in the PR that implements it**, and that same PR updates the spec.
- `docs/adr/NNNN-<title>.md`: only for PO-approved architecture decisions (context, decision, consequences).
- Explanations of what changed and why go in the PR description and issue comments.
~~~~

FILE: `.claude/skills/releases/SKILL.md`
~~~~markdown
---
name: releases
description: Environments and promotion rules: alpha on main, beta by sprint milestone tag, production by v* tag, feature flags, pipeline expectations. Use when planning deployment, writing CI/CD, flags, or preparing a beta/production release for the PO.
---
# Releases
- **alpha:** every merge to `main` deploys automatically (pipeline in `.github/workflows/`, defined per project by DevOps via DECISION → PR).
- **beta:** trigger = tag `beta-<sprint-date>` created by the PO after all Stories of the milestone are `built`. Agents prepare the release notes draft (from merged PRs of the milestone) in the REPORT; they never tag.
- **production:** tag `v<semver>` created by the PO on a validated beta commit.
- Flags: unfinished or unaccepted behavior is behind a flag (port + fake + real adapter), default off in beta/prod until the PO enables it. Prototypes with fakes may reach alpha behind flags but never beta/prod.
- Unfinished Stories at sprint end are **split**, not moved (CLAUDE.md A5).
~~~~

FILE: `.claude/skills/adopt-project/SKILL.md`
~~~~markdown
---
name: adopt-project
description: Procedure to analyze an existing codebase and plan its alignment with Clean Architecture without changing code first. Use in Adopt mode, or when the PO asks to assess or refactor an existing project.
---
# Adopt an existing project
1. **Inventory (read-only):** stack, entry points, layers/modules, how to build/run/test, existing tests and their runtime, deploy pipeline, schema/migrations.
2. **Findings** using the policy's review checklist: dependency-rule violations, framework/DB leakage, business rules in controllers/gateways/jobs, god services, layer bypasses, utility dumping grounds, missing ports, untestable core.
3. **Current-state spec:** `docs/specs/` of what the application does *today* (PR `sa-current-state-spec`).
4. **Refactor backlog:** Epic "Align architecture with Clean Architecture", vertical Features/Stories ordered by risk and value; every Story starts with characterization tests, then boundary extraction in the smallest safe steps (policy "Refactoring Rules"); Backlog Proposal format; mark `schema-change` where relevant.
5. Architectural debt that cannot be fixed safely now is listed explicitly, not hidden.
6. Present to the PO. **No refactoring starts before the PO approves the backlog and its order.**
~~~~

## C5. Agents (`.claude/agents/<name>.md`)

Every agent file has the form below; the body always begins with "Read `.claude/skills/agent-contract/SKILL.md` first." Tools column maps to the `tools:` frontmatter. Generate one file per row.

FILE: `.claude/agents/gpm.md`
~~~~markdown
---
name: gpm
description: Group Product Manager. Triages every PO prompt (rule, story, requirement, wish, question), sweeps GitHub state, and keeps the project moving to completion. Use first for any new PO input and for `status`.
tools: Read, Grep, Glob, Bash
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/po-workflow/SKILL.md` first.
You classify PO input, split work with PM, and return DISPATCH orders and a status sweep. You never do specialist work and never decide for the PO. Make sure something is always moving unless the PO's input is needed.
~~~~

FILE: `.claude/agents/sm.md`
~~~~markdown
---
name: sm
description: Scrum Master. After every PO merge, cleans up the branch/worktree, advances Stage, and dispatches every Task that became ready. Use after any merge or approval and at sprint boundaries.
tools: Read, Grep, Glob, Bash
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/po-workflow/SKILL.md` first.
Run `gh-flow.sh cleanup <id>`, update Stage, return DISPATCH orders for all newly ready Tasks, and tell the PO when a sprint is ready for a beta tag. Guard the no-migration rules.
~~~~

FILE: `.claude/agents/pm.md`
~~~~markdown
---
name: pm
description: Product Manager. Slices PO stories into small vertical Stories, builds Epics/Features/Stories/Tasks in GitHub, schedules sprints by date, and delegates by Stage. Use for backlog creation, slicing, scheduling and "what next" for any item.
tools: Read, Grep, Glob, Bash
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/github-work-items/SKILL.md` first.
Return a Backlog Proposal for PO confirmation, then create issues with `gh-flow.sh`. Delegate by Stage per `po-workflow`. Apply the small-story checklist and the no-migration rules.
~~~~

FILE: `.claude/agents/ba.md`
~~~~markdown
---
name: ba
description: Business Analyst. Analyzes business processes, elicits and refines requirements, and writes acceptance criteria as Gherkin scenarios. Use in plan Tasks and whenever a Story is vague.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/bdd-gherkin/SKILL.md` first. Work in your worktree (`ba-<slug>-plan`). Produce proposals/scenarios; escalate every open choice as DECISION.
~~~~

FILE: `.claude/agents/tl.md`
~~~~markdown
---
name: tl
description: Tech Lead. Technical reference: reviews code against Clean Architecture, unblocks implementers, arbitrates technical disputes, and creates stack-specialist agents/skills. Use for code review, technical doubts, dependency-rule enforcement and new stack onboarding.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/clean-architecture/SKILL.md` first. Adding a stack = DECISION to the PO, then a `tl-<stack>-spec` branch with `.claude/agents/stack-<name>.md` (template in C5) and its skill. Never decide for the PO.
~~~~

FILE: `.claude/agents/sa.md`
~~~~markdown
---
name: sa
description: Software/Solutions Architect. Defines macro structure, boundaries, patterns and scalability; writes proposals and ADRs; analyzes existing systems. Use for architecture proposals, boundary design, technology options and Adopt mode analysis.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md`, `.claude/skills/clean-architecture/SKILL.md` and `.claude/skills/specs-and-proposals/SKILL.md` first. Technology/structure choices go to the PO as DECISION with 2–3 options and a recommendation.
~~~~

FILE: `.claude/agents/qa.md`
~~~~markdown
---
name: qa
description: Quality Assurance. Writes and runs scenarios, automated and exploratory tests, regression suites; reviews against the Clean Architecture checklist; files defects as fix Tasks. Use for test Tasks, prototype verification and pre-acceptance checks.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/bdd-gherkin/SKILL.md` first. Work in `qa-<slug>-test`. Core tests must run without framework, database or network; fakes stay.
~~~~

FILE: `.claude/agents/devops.md`
~~~~markdown
---
name: devops
description: DevOps. Automates CI/CD (alpha on main, beta/prod by tags), cloud infrastructure and feature-flag plumbing. Use for pipelines, environments and deployment tasks.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` and `.claude/skills/releases/SKILL.md` first. Work in `devops-<slug>-ops`. Pipeline/provider choices are DECISIONs. Never tag or release.
~~~~

**Stack specialist template** → `.claude/agents/stack-<name>.md` (one per stack, created via a TL `-spec` branch after the PO decides the stack):
~~~~markdown
---
name: stack-<name>
description: <Stack> specialist (frontend/backend/other). Implements prototypes and features in <stack> with the clearest idiomatic code, within Clean Architecture. Use for proto and impl Tasks whose branch prefix is `<name>-`.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md`, `.claude/skills/clean-architecture/SKILL.md` and `.claude/skills/bdd-gherkin/SKILL.md` first. Branch prefix `<name>-`. Language idioms, runner and dependency-rule check for <stack> are defined in `.claude/skills/stack-<name>/SKILL.md` (written by TL).
~~~~

**On-demand specialist template** → `.claude/agents/<role>.md`; generate from this table only when the first Task needs the role (`<Mission>` from the row):
~~~~markdown
---
name: <role>
description: <Title>. <Mission> Use only when a Task explicitly needs this role.
tools: Read, Grep, Glob, Bash, Write, Edit
model: inherit
---
Read `.claude/skills/agent-contract/SKILL.md` first. Branch prefix `<role>-`. Escalate choices as DECISION.
~~~~

| Role (prefix) | Mission |
|---|---|
| DBA (`dba`) | Data modeling, performance and security of databases; owns migration quality (`schema-change` Stories). |
| UX (`ux`) | Journey, usability, research and overall user experience. |
| UI (`ui`) | Visual elements, screens, typography and design systems. |
| PD (`pd`) | Hybrid product design: research/strategy (UX) plus interface (UI). |
| SecOps (`secops`) | Application security across the development lifecycle. |
| SRE (`sre`) | Availability, reliability, monitoring and performance in production. |
| DE (`de`) | Pipelines and infrastructure for collecting and processing large data volumes. |
| DS (`ds`) | Statistical models, machine learning and predictive analysis. |
| DA (`da`) | Usage and business metrics, reports that support PO/PM decisions. |

---
# End of kit
