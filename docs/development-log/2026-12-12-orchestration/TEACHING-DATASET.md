# Teaching Dataset: Natural-Language → Command Mapping


This dataset teaches the Formal AI agent (and the `$` start-command) to map natural-language task instructions to concrete commands and tool actions. It was extracted from the 2026-12-12 orchestration conversation transcript (`raw/conversation-transcript.part-*.md`, 15 parts, session `ses_d9e360a5bffeaaCX0UvsvCr0bx`), in which a user directed an agent to audit and develop several repositories: **disk-space-saviour** (`dss`, link-foundation), **formal-ai** (link-assistant), and related GitHub work (issues, pull requests, CI/CD). Each entry pairs a self-contained natural-language instruction — the kind of phrasing a user would type into a `$` start-command — with the concrete command or tool action it maps to, plus a one-line context note. Near-identical actions were deduplicated; secrets, tokens, device codes, and credentials are redacted.


**Categories:** `repo-audit`, `issue-tracking`, `git-pr`, `ci-cd`, `testing`, `formal-ai-delegation`, `requirements-tracking`, `feature-development`, `exploration`, `conversation-recording`, `auth-setup`, `research`


**Total entries:** 137


> Note: the task brief mentioned `shadow-mode` and `start-command` categories; neither appears in this transcript (they were illustrative examples). The categories below reflect what was actually exercised in the conversation.


## repo-audit (11 entries)


### repo-audit #1

- **Natural language:** Install disk-space-saviour globally from npm and verify the dss command is available.
- **Command/action:** `npm install -g disk-space-saviour@latest; which dss; dss --version`
- **Context:** First step of the dss audit; confirms the published package installs and runs.

### repo-audit #2

- **Natural language:** Show dss's help output to learn its commands and options.
- **Command/action:** `dss --help`
- **Context:** Orientation before scanning; lists scan/clean subcommands and flags.

### repo-audit #3

- **Natural language:** Run a full dss scan of the home directory and save the JSON results for analysis.
- **Command/action:** `timeout 600 dss scan --json > /tmp/opencode/dss-scan.json`
- **Context:** Core audit scan; JSON output is parsed for totals, errors, and cleanup candidates.

### repo-audit #4

- **Natural language:** Run dss clean in dry-run mode to preview what would be freed without deleting anything.
- **Command/action:** `timeout 300 dss clean --dry-run`
- **Context:** Dry-mode verification requested in the original task ('works as expected in dry mode').

### repo-audit #5

- **Natural language:** Summarize the dss scan results: totals, errors, notes, Docker data, and the largest cleanup candidates with their blockers.
- **Command/action:** `python3 - <<'EOF' ... reads /tmp/opencode/dss-scan.json and prints totals/errors/blockers/items EOF`
- **Context:** Analysis of the saved scan JSON to decide what to report as issues.

### repo-audit #6

- **Natural language:** Scan the Archive drive with the projects scanner to check for missed project disk usage.
- **Command/action:** `timeout 240 dss scan /home/konard/Archive --scanner projects --fresh --json`
- **Context:** Answers 'so nothing big is missing in the scan?' by exercising the projects scanner.

### repo-audit #7

- **Natural language:** Check the latest published disk-space-saviour version and dist-tags on npm.
- **Command/action:** `npm view disk-space-saviour version dist-tags --json`
- **Context:** Confirms which release to test before local release testing.

### repo-audit #8

- **Natural language:** Install the latest dss release into a temp directory and exercise it locally with an isolated state directory.
- **Command/action:** `export DSS_AUDIT_DIR=/tmp/opencode/dss-release-test/audit XDG_STATE_HOME=/tmp/opencode/dss-release-test/state; ./node_modules/.bin/dss usage --json --min-size 500M`
- **Context:** 'Now use latest release and test it locally'; isolated dirs avoid touching real state.

### repo-audit #9

- **Natural language:** Run safe cleaning to actually free disk space and report what was removed.
- **Command/action:** `./node_modules/.bin/dss clean --report /tmp/opencode/release-full.json --tier safe --yes`
- **Context:** 'Do safe cleaning' (seq 4862); freed ~12.8 GiB using the published 0.27.x release.

### repo-audit #10

- **Natural language:** Serve the scan report in a browser using dss view and verify it responds.
- **Command/action:** `bun bin/dss.js view --no-open; curl -s http://127.0.0.1:4873/ping`
- **Context:** Viewer verification for issue #77; checks the local server and report route.

### repo-audit #11

- **Natural language:** Check dss usage accounting with a minimum size threshold.
- **Command/action:** `./node_modules/.bin/dss usage --json --min-size 500M`
- **Context:** Release verification; confirms usage totals and the --min-size filter work.

## issue-tracking (16 entries)


### issue-tracking #1

- **Natural language:** File GitHub issues in link-foundation/disk-space-saviour for each scan finding, labeled bug, with a detailed reproduction body.
- **Command/action:** `gh issue create --repo link-foundation/disk-space-saviour --title "Non-root Linux: unreadable root processes block every item, so dry run plans 0 B" --body-file /tmp/opencode/issues/01-unreadable-root-blocks-all.md --label bug`
- **Context:** First issue batch from the dss audit (later numbered #65-#68); repeated for the other three findings.

### issue-tracking #2

- **Natural language:** Draft issue reports for the scan findings as local markdown files before filing them.
- **Command/action:** `write /tmp/opencode/issues/01-unreadable-root-blocks-all.md, 02-obsolete-vscode-extensions.md, 03-missing-common-caches.md, 04-linux-swap-label.md`
- **Context:** Preparation step so each issue body is reviewed before creation.

### issue-tracking #3

- **Natural language:** Create an umbrella issue in disk-space-saviour tracking all findings and requested capabilities from the 0.27.0 local test.
- **Command/action:** `gh issue create --repo link-foundation/disk-space-saviour --title 'Umbrella: 0.27.0 local test findings and requested capabilities' --label enhancement --body-file umbrella.md`
- **Context:** Umbrella issue #71 consolidates findings and feature requests (seq 5061).

### issue-tracking #4

- **Natural language:** Add all open issues to the umbrella issue as a task list in its body.
- **Command/action:** `curl -s 'https://api.github.com/repos/link-foundation/disk-space-saviour/issues?state=open&per_page=100' then PATCH issue #64 body with an 'Open follow-ups' checklist (#65-#68)`
- **Context:** 'Add all open issues to umbrella issue' (seq 864); done via REST API because of token constraints.

### issue-tracking #5

- **Natural language:** Mark issues with modern GitHub features: bug/feature issue types, sub-issues, and blockers.
- **Command/action:** `python3 /tmp/opencode/apply-modern.py  # GraphQL/REST issue-type + sub-issue mutations`
- **Context:** 'Clearly marked bug/feature, sub issues, blockers ... using modern GitHub features' (seq 919/1164).

### issue-tracking #6

- **Natural language:** Read the body of issue #64 to extract its requirements.
- **Command/action:** `gh issue view 64 --repo link-foundation/disk-space-saviour --json body --jq .body`
- **Context:** Requirements gathering before developing the issue-64 fix.

### issue-tracking #7

- **Natural language:** Comment on issue #73 noting that uninstall via apt/pip needs working registries (relates #79).
- **Command/action:** `gh issue comment 73 --repo link-foundation/disk-space-saviour --body 'Related: #79 - uninstall via apt/pip/etc. needs a working registry.'`
- **Context:** Cross-linking findings so related issues stay consistent (seq 5469).

### issue-tracking #8

- **Natural language:** Update the umbrella issue body with the latest findings.
- **Command/action:** `gh issue edit 71 --repo link-foundation/disk-space-saviour --body-file umbrella.md`
- **Context:** Keeps the umbrella current as new findings arrive (seq 5469).

### issue-tracking #9

- **Natural language:** Close issue #76 with a comment summarizing how each part of Links Notation was delivered.
- **Command/action:** `gh issue close 76 --repo link-foundation/disk-space-saviour --comment "Done. Links Notation is now the default representation across the project: ..."`
- **Context:** Closing delivered issues with evidence of delivery (seq 15967).

### issue-tracking #10

- **Natural language:** Close issues #80 and #81 as completed after their follow-ups landed.
- **Command/action:** `gh issue comment 80 --body-file /tmp/opencode/close-80.md && gh issue close 80 --reason completed  # same for #81`
- **Context:** Issue cleanup once dependent work merged (seq 25066).

### issue-tracking #11

- **Natural language:** Check an issue's timeline for cross-references and linked pull requests.
- **Command/action:** `gh api repos/link-foundation/disk-space-saviour/issues/$n/timeline --jq '[.[] | select(.event=="cross-referenced")}'`
- **Context:** Verifies every issue has a linked PR before closing it (seq 9638).

### issue-tracking #12

- **Natural language:** Comment on issue #80 explaining it overlaps #73 and will be delivered as part of #73's design.
- **Command/action:** `gh issue comment 80 --body "Tracked under umbrella #71 ... overlaps heavily with #73 ..."`
- **Context:** Deduplicates requirements across issues so they are not double-implemented (seq 9638).

### issue-tracking #13

- **Natural language:** Report an issue in link-assistant/formal-ai that cargo builds are network-limited by lindera dictionary downloads, requesting vendored tarballs, prebuilt Ubuntu/Kubuntu and macOS binaries, and a long-term lindera replacement.
- **Command/action:** `gh issue create --repo link-assistant/formal-ai --title "Cargo builds are network-limited by lindera.dev dictionary downloads: vendor the tarballs, ship prebuilt Ubuntu/Kubuntu and macOS binaries, and evaluate replacing lindera long-term" --body-file ...`
- **Context:** formal-ai issue #1708 (seq 28149/28183); marked tracking-only, out of current scope.

### issue-tracking #14

- **Natural language:** Report an issue to the OpenCode project that the background service daemon ignores OPENCODE_CONFIG, OPENCODE_CONFIG_DIR, and OPENCODE_CONFIG_CONTENT.
- **Command/action:** `gh issue create --repo anomalyco/opencode --title "Background service daemon ignores OPENCODE_CONFIG/OPENCODE_CONFIG_DIR/OPENCODE_CONFIG_CONTENT" --body-file /tmp/opencode/opencode-bug-report.md`
- **Context:** Upstream bug found while wiring formal-ai through opencode (seq 29056/29131).

### issue-tracking #15

- **Natural language:** List the labels defined in the repo before filing issues.
- **Command/action:** `gh label list --repo link-foundation/disk-space-saviour`
- **Context:** Label hygiene so issues use existing labels.

### issue-tracking #16

- **Natural language:** List all issues in the repo with number, title, state, and labels.
- **Command/action:** `gh issue list --repo link-foundation/disk-space-saviour --limit 6 --state all --json number,title,state,labels`
- **Context:** Repo state overview during the audit.

## git-pr (16 entries)


### git-pr #1

- **Natural language:** Clone disk-space-saviour shallow into a temp directory for development.
- **Command/action:** `git clone --depth 1 https://github.com/link-foundation/disk-space-saviour dss-repo`
- **Context:** Dev setup in /tmp/opencode for issue-driven work.

### git-pr #2

- **Natural language:** Create a branch for the issue-64 fix.
- **Command/action:** `git checkout -b fix/issue-64-detect-regenerable-data`
- **Context:** Branch-per-issue workflow in a temporary directory.

### git-pr #3

- **Natural language:** Install the repo's dependencies.
- **Command/action:** `npm install --no-audit --no-fund`
- **Context:** Run after clone so tests and lint can run locally.

### git-pr #4

- **Natural language:** Commit the fix with a descriptive message referencing the issue number.
- **Command/action:** `git add -A && git commit -m "fix: complete regenerable-data detection (#64) - ..."`
- **Context:** Conventional-commit style linking the issue.

### git-pr #5

- **Natural language:** Push the branch to origin with upstream tracking.
- **Command/action:** `git push -u origin fix/issue-64-detect-regenerable-data`
- **Context:** Publishes the branch so a PR and CI can run.

### git-pr #6

- **Natural language:** Open a pull request for the issue-64 fix against main.
- **Command/action:** `gh pr create --repo link-foundation/disk-space-saviour --base main --head fix/issue-64-detect-regenerable-data --title "fix: complete regenerable-data detection (#64)" --body-file /tmp/opencode/pr-body.md`
- **Context:** First feature PR developed fully in a pull request with sub-issues.

### git-pr #7

- **Natural language:** Check whether a pull request is mergeable.
- **Command/action:** `gh pr view 83 --json mergeable,mergeStateStatus -q '.mergeable + " " + .mergeStateStatus'`
- **Context:** Pre-merge check before landing.

### git-pr #8

- **Natural language:** Merge pull request #83 and delete its branch.
- **Command/action:** `gh pr merge 83 --merge --delete-branch`
- **Context:** Lands the physical-cores worker-pool PR.

### git-pr #9

- **Natural language:** List pull requests from a branch.
- **Command/action:** `gh pr list --repo link-foundation/disk-space-saviour --head fix/0.27-findings --json number,url,state`
- **Context:** PR tracking while watching CI.

### git-pr #10

- **Natural language:** Create a git worktree for main to inspect it without switching branches.
- **Command/action:** `git worktree add /tmp/opencode/dss-main main`
- **Context:** Parallel inspection of main while a feature branch is checked out.

### git-pr #11

- **Natural language:** Update the local main branch from origin.
- **Command/action:** `git fetch origin main --quiet && git pull origin main`
- **Context:** Sync before rebasing or comparing branches.

### git-pr #12

- **Natural language:** Rebase the feature branch onto the latest main.
- **Command/action:** `git rebase origin/main`
- **Context:** Keeps PR branches current to avoid merge conflicts.

### git-pr #13

- **Natural language:** Close pull request #93, then reopen it when needed.
- **Command/action:** `gh pr close 93  # and gh pr reopen 93`
- **Context:** PR lifecycle management during CI debugging (seq 25066).

### git-pr #14

- **Natural language:** Trigger the release workflow manually on a branch for an instant patch release.
- **Command/action:** `gh workflow run release.yml --ref feat/77-viewer -f release_mode=instant -f bump_type=patch`
- **Context:** Cuts a release to test the viewer feature end-to-end (seq 25066).

### git-pr #15

- **Natural language:** List the most recent git tags.
- **Command/action:** `git tag --sort=-creatordate | head -5`
- **Context:** Release verification after tagging.

### git-pr #16

- **Natural language:** Show the current branch and latest commit.
- **Command/action:** `git branch --show-current && git log --oneline -1`
- **Context:** Quick state check before committing or pushing.

## ci-cd (9 entries)


### ci-cd #1

- **Natural language:** List recent CI runs on main for disk-space-saviour.
- **Command/action:** `gh run list --repo link-foundation/disk-space-saviour --branch main --limit 20`
- **Context:** CI status check after a merge ('check CI/CD status on main').

### ci-cd #2

- **Natural language:** Show the failed job logs of a CI run.
- **Command/action:** `gh run view <run-id> --log-failed | grep -E "FAIL|Error|error|fail"`
- **Context:** Diagnosing which jobs failed and why.

### ci-cd #3

- **Natural language:** Watch a CI run until it finishes and report the exit status.
- **Command/action:** `gh run watch 48688153115 --repo link-foundation/disk-space-saviour --exit-status --interval 20`
- **Context:** Waiting for a run to go green before merging.

### ci-cd #4

- **Natural language:** Rerun only the failed jobs of a CI run.
- **Command/action:** `gh run rerun 48817237655 --failed`
- **Context:** Recovers flaky or transient job failures without redoing the whole matrix.

### ci-cd #5

- **Natural language:** After merging, check CI/CD status on main and fix only the critical errors to make the pipeline green.
- **Command/action:** `gh run list --branch main; fix workflow/tests; gh pr create --base main --head fix/main-ci-green --title "fix(ci): keep main pipeline green after release" --body-file pr-body-ci.md`
- **Context:** 'I merged, check CI/CD status on main, and fix only critical errors' (seq 3810).

### ci-cd #6

- **Natural language:** Open a draft probe pull request to test pull_request CI event delivery.
- **Command/action:** `gh pr create --title "chore: CI probe" --body "Testing pull_request event delivery. Will close immediately." --draft --base main`
- **Context:** CI debugging when events were not firing (seq 25066).

### ci-cd #7

- **Natural language:** Run the local CI gates before pushing to formal-ai.
- **Command/action:** `node experiments/formal_ai_subagent/local-gates.mjs`
- **Context:** Pre-push validation so a push counts (formal-ai AGENTS.md single-push gate).

### ci-cd #8

- **Natural language:** Switch the dss test matrix to Bun only, dropping Node and Deno.
- **Command/action:** `gh pr create --base main --head chore/bun-first-testing --title "ci: run the test matrix on Bun only" --body "Drop Node.js and Deno from the CI test matrix ..."`
- **Context:** 'go away from nodejs testing ... bun-first approach' (seq 11202/11786).

### ci-cd #9

- **Natural language:** Verify that Rust CI jobs in formal-ai run only after JavaScript checks pass (or only on main).
- **Command/action:** `grep -rn "needs:\|event_name != 'pull_request'" .github/workflows/  # confirm Rust/cargo jobs are guarded behind the JS gate`
- **Context:** 'Rust checks must be triggered only after all JavaScript checks pass' (seq 34904); verified via workflow guards.

## testing (14 entries)


### testing #1

- **Natural language:** Run specific dss test files with node --test and a timeout.
- **Command/action:** `node --test --test-timeout=30000 tests/issue-65-unreadable-processes.test.js tests/issue-66-vscode-obsolete.test.js tests/issue-67-common-caches.test.js tests/swap.test.js`
- **Context:** Verifies the new issue-specific tests pass before committing.

### testing #2

- **Natural language:** Run the full dss test suite.
- **Command/action:** `node --test --test-timeout=60000 --test-concurrency=4 tests/*.test.js`
- **Context:** Full regression run before opening a PR.

### testing #3

- **Natural language:** Run a test file with bun.
- **Command/action:** `bun test --timeout 30000 tests/issue-75-real-core-workers.test.js`
- **Context:** bun-first testing approach for speed.

### testing #4

- **Natural language:** Run the repo's lint script.
- **Command/action:** `npm run lint:node  # later: bun run lint`
- **Context:** Lint gate; switched to bun after the bun-first pivot.

### testing #5

- **Natural language:** Format source and tests with prettier.
- **Command/action:** `npx prettier --write src tests  # later: bunx prettier --write <files>`
- **Context:** Formatting before commit so CI format checks pass.

### testing #6

- **Natural language:** Run eslint with zero warnings allowed, auto-fixing where possible.
- **Command/action:** `npx eslint src tests --max-warnings 0  # later: bunx eslint <files> --fix`
- **Context:** Lint gate catching duplication and style issues.

### testing #7

- **Natural language:** Validate the changeset for the release.
- **Command/action:** `node scripts/validate-changeset.mjs`
- **Context:** Release hygiene; changesets drive version bumps.

### testing #8

- **Natural language:** Check Rust formatting without building.
- **Command/action:** `cargo fmt --all -- --check`
- **Context:** Rust lint that needs no compile (formal-ai AGENTS.md rule).

### testing #9

- **Natural language:** Type-check the Rust library.
- **Command/action:** `cargo check --lib`
- **Context:** Fast Rust type check before a full build.

### testing #10

- **Natural language:** Run clippy with warnings denied.
- **Command/action:** `cargo clippy --manifest-path rust/Cargo.toml --locked --lib --bins --all-features -- -D warnings`
- **Context:** Rust lint in formal-ai with a bounded target dir.

### testing #11

- **Natural language:** Audit the Rust lockfile for security advisories.
- **Command/action:** `cargo audit --file rust/Cargo.lock --deny warnings`
- **Context:** Dependency security audit in CI.

### testing #12

- **Natural language:** Validate that the Rust lockfile resolves.
- **Command/action:** `cargo metadata --locked --format-version 1`
- **Context:** Confirms Cargo.lock is consistent with Cargo.toml.

### testing #13

- **Natural language:** Install JS dependencies with bun matching CI.
- **Command/action:** `bun install --frozen-lockfile --ignore-scripts`
- **Context:** Reproduces the CI install environment locally.

### testing #14

- **Natural language:** Run the requirements-delivery gate.
- **Command/action:** `bun scripts/check-requirements.mjs`
- **Context:** CI gate that fails when any requirement in REQUIREMENTS.md is not delivered.

## formal-ai-delegation (17 entries)


### formal-ai-delegation #1

- **Natural language:** Build formal-ai from source with cargo into a shared target directory.
- **Command/action:** `cd ~/Archive/formal-ai/rust && export CARGO_TARGET_DIR=$HOME/Archive/tmp/formal-ai-target CARGO_INCREMENTAL=0 CARGO_BUILD_JOBS=4 && cargo build`
- **Context:** Local cargo build of formal-ai; shared target dir avoids duplicate caches.

### formal-ai-delegation #2

- **Natural language:** Work around the lindera dictionary download by fetching the tarball with curl into the build output directory.
- **Command/action:** `curl -sS -C - -o "$OUT/mecab-jieba-0.1.1.tar.gz" https://lindera.dev/mecab-jieba-0.1.1.tar.gz`
- **Context:** Unblocks the cargo build when lindera.dev is unreachable (seq 27940).

### formal-ai-delegation #3

- **Natural language:** Download the lindera jieba release tarball from GitHub.
- **Command/action:** `gh release download 7.4.2 --repo lindera/lindera --pattern "lindera-jieba-7.4.2.zip"`
- **Context:** Checks whether a GitHub-hosted tarball can replace the lindera.dev download.

### formal-ai-delegation #4

- **Natural language:** Run the smallest formal-ai smoke test through the with-opencode wrapper.
- **Command/action:** `~/Archive/tmp/formal-ai-target/debug/formal-ai with opencode run "hi"`
- **Context:** Task-ladder rung T0; the wrapper auto-starts a temporary server.

### formal-ai-delegation #5

- **Natural language:** Start the formal-ai server locally on port 8080.
- **Command/action:** `formal-ai serve --host 127.0.0.1 --port 8080`
- **Context:** Server that opencode talks to when driven as a model provider.

### formal-ai-delegation #6

- **Natural language:** Delegate a task to formal-ai via its agent CLI using opencode.
- **Command/action:** `formal-ai agent run --cli opencode --task "Read issues-bodies/1-body.md and issues/1-comments.md, then write requirements/issue-1-e.md listing the requirements those files describe as bullets." --workspace <ws> --model formal-ai --base-url http://127.0.0.1:8081`
- **Context:** Core delegation pattern (seq 32636/34905); formal-ai does the read/write itself.

### formal-ai-delegation #7

- **Natural language:** Run a task with the local Qwen model through the opencode CLI.
- **Command/action:** `opencode run -m strata/qwen "Read the file issues-bodies/1-body.md ... Then write a file requirements/issue-1.md containing the requirements as bullets."`
- **Context:** Qwen reference run to compare against formal-ai (seq 29131).

### formal-ai-delegation #8

- **Natural language:** Test the formal-ai model as an opencode provider.
- **Command/action:** `opencode run -m formalai/formal-ai "hi"`
- **Context:** Provider wiring test while debugging model resolution.

### formal-ai-delegation #9

- **Natural language:** Run opencode with an isolated config pointing at the local formal-ai server.
- **Command/action:** `OPENCODE_CONFIG=/tmp/opencode/t0-iso/opencode.json opencode run -m formalai/formal-ai "hi"`
- **Context:** Isolated-config workaround while the daemon ignores OPENCODE_CONFIG (upstream bug).

### formal-ai-delegation #10

- **Natural language:** Run the formal-ai JavaScript server in agent mode for debugging.
- **Command/action:** `node js/server/main.mjs --host 127.0.0.1 --port 8081 --agent-mode`
- **Context:** JS-first debugging server on a separate port from the Rust server.

### formal-ai-delegation #11

- **Natural language:** Define a task ladder from the smallest smoke test up to the full requirements audit.
- **Command/action:** `write /tmp/opencode/tasks/task-ladder.md  # T0 smoke -> T1 read-only -> T2 file write -> T3 audit inventory -> T4 REQUIREMENTS.md + CI gate`
- **Context:** Escalation plan: start with smallest tasks, escalate only when stable (seq 27398).

### formal-ai-delegation #12

- **Natural language:** Compare formal-ai's answer with the local Qwen model's answer on the same task using their conversation logs.
- **Command/action:** `run both on the same task; read ~/.formal-ai/dialog-logs/*.conversation.lino and opencode.db session messages`
- **Context:** Teaches formal-ai from Qwen's trace to do similar or better (seq 27313/30105).

### formal-ai-delegation #13

- **Natural language:** List formal-ai's registered clients.
- **Command/action:** `formal-ai clients --format json`
- **Context:** Client registry inspection to see how opencode is driven (seq 43312).

### formal-ai-delegation #14

- **Natural language:** Inspect formal-ai dialog logs to see what the model actually did.
- **Command/action:** `ls -t ~/.formal-ai/dialog-logs/ | head; cat <latest>.conversation.lino`
- **Context:** Failure diagnosis by reading the model's conversation trace.

### formal-ai-delegation #15

- **Natural language:** Change formal-ai's default model selector to link-assistant/formal-ai or plain formal-ai, keeping formalai/* as a compatibility alias.
- **Command/action:** `edit js/server/repository-authoring.mjs  # default model selector`
- **Context:** 'formalai/formal-ai looks like a bug ... defaults should be updated' (seq 28364).

### formal-ai-delegation #16

- **Natural language:** Export an opencode session.
- **Command/action:** `opencode session export ses_d954d85d6ffeyj2GiWClBpFsGR`
- **Context:** Conversation capture for the development log (seq 34905).

### formal-ai-delegation #17

- **Natural language:** Use formal-ai (not manual bash) to read and write files, escalating task size only as it proves capable.
- **Command/action:** `formal-ai agent run --cli opencode --task "<natural-language task>"`
- **Context:** Orchestration principle: prefer formal-ai for every read/write; do it manually only when formal-ai fails (seq 44105/44396).

## requirements-tracking (10 entries)


### requirements-tracking #1

- **Natural language:** Create REQUIREMENTS.md in the dss docs listing every requirement discovered across the repository history with its delivery status.
- **Command/action:** `generate docs/REQUIREMENTS.md  # via node scripts / gen-requirements.mjs from the audit corpus`
- **Context:** 'Create REQUIREMENTS.md document in docs' (seq 27313); scope is the entire dss history.

### requirements-tracking #2

- **Natural language:** Add a CI gate that fails when any requirement is not delivered.
- **Command/action:** `write scripts/check-requirements.mjs and wire it into CI`
- **Context:** 'CI/CD must fail if any of requirements are not delivered'; loops until all are delivered.

### requirements-tracking #3

- **Natural language:** Extract requirements from each issue's body and comments into per-issue requirement files using formal-ai.
- **Command/action:** `formal-ai agent run --cli opencode --task "Read issues-bodies/<N>-body.md and issues/<N>-comments.md, then write requirements/issue-<N>.md listing the requirements those files describe as bullets." --workspace <ws> --model formal-ai --base-url http://127.0.0.1:8081`
- **Context:** Per-issue extraction run through formal-ai (seq 34905/36366).

### requirements-tracking #4

- **Natural language:** Extract requirements from each issue using the local Qwen model as a reference.
- **Command/action:** `opencode run -m strata/qwen "Read issues-bodies/<N>-body.md ... write requirements/issue-<N>.md ..."`
- **Context:** Reference extraction used to compare and teach formal-ai.

### requirements-tracking #5

- **Natural language:** Record the orchestration decisions in a formal-ai architect note.
- **Command/action:** `write docs/architect-notes/2026-12-12-orchestrate-formal-ai-to-deliver-the-dss-requirements.md`
- **Context:** Architect note captures key decisions so they can be referenced later (seq 29131).

### requirements-tracking #6

- **Natural language:** Record key decisions in the dss DECISIONS.md.
- **Command/action:** `write docs/DECISIONS.md`
- **Context:** Decision log committed in the dss PR (seq 29131).

### requirements-tracking #7

- **Natural language:** Map each requirement to its source issue and delivering pull request to verify delivery.
- **Command/action:** `python3 script parsing REQUIREMENTS.md + prs.json to build REQ -> issue -> PR mapping`
- **Context:** Traceability check that each requirement is honestly delivered (seq 43797).

### requirements-tracking #8

- **Natural language:** Test the requirements gate by flipping a status to not-delivered and confirming it fails.
- **Command/action:** `awk flip first '- Status: delivered' to not-delivered; bun scripts/check-requirements.mjs`
- **Context:** Gate self-test proving CI fails on undelivered requirements (seq 36366).

### requirements-tracking #9

- **Natural language:** Open draft pull requests for the requirements audit in dss and formal-ai.
- **Command/action:** `gh pr create --draft --base main --head requirements-audit --title "Full requirements audit: REQUIREMENTS.md + CI gate, delivered via Formal AI" --body-file pr-body-dss.md  # and a formal-ai PR on orchestrated-requirements-audit`
- **Context:** Makes work progress visible and inspectable (seq 28428/29131).

### requirements-tracking #10

- **Natural language:** Summarize and deduplicate all user requirements from this conversation into a quick-refresh document.
- **Command/action:** `write a summarized requirements document (deduplicated, concisely rephrased)`
- **Context:** 'summarized (deduplicated and concisely rephrased version)' so work can be refreshed quickly (seq 44310).

## feature-development (11 entries)


### feature-development #1

- **Natural language:** Fix detection of regenerable data so dry-run no longer under-reports (issue #64).
- **Command/action:** `edit src/scan.js + tests; gh pr create --title "fix: complete regenerable-data detection (#64)"`
- **Context:** First PR developed fully in a temporary directory with all sub-issues.

### feature-development #2

- **Natural language:** Size the background worker pool to the machine's physical core count and add a --jobs override (issue #75).
- **Command/action:** `gh pr create --title "feat: size worker pool to physical cores, add --jobs override (#75)"`
- **Context:** 'background workers ... all real cores' (seq 5061); replaced fixed mapLimit limits.

### feature-development #3

- **Natural language:** Add consent-based detection and cleanup of installed software (VS Code leftovers, Steam, JetBrains, global Python packages, Rust toolchain) (issue #73).
- **Command/action:** `gh pr create --title "feat: consent-based cleanup of installed software (#73)"`
- **Context:** Installed-software detection with user confirmation and official-first uninstall.

### feature-development #4

- **Natural language:** Add a gaps command reporting disk usage no rule recognises (issue #74).
- **Command/action:** `gh pr create --title "feat: report unrecognised disk usage with dss gaps (#74)"`
- **Context:** 'finding gaps it cannot recognize' so users can report them automatically.

### feature-development #5

- **Natural language:** Add a Links Notation report serializer (issue #76, PR A).
- **Command/action:** `gh pr create --title "feat: add Links Notation report serializer (#76)"`
- **Context:** First step of associative-tech-stack adoption; round-trip reportToLino/reportFromLino.

### feature-development #6

- **Natural language:** Make Links Notation the default report output while keeping --json unchanged (issue #76, PR B).
- **Command/action:** `gh pr create --title "feat: print Links Notation by default, keep --json unchanged (#76)"`
- **Context:** Default output switch; JSON remains available via --json.

### feature-development #7

- **Natural language:** Read dss options from Links Notation config files (issue #76, PR C).
- **Command/action:** `gh pr create --title "feat: read options from Links Notation config files (#76)"`
- **Context:** 'all configuration and CLI options are also via links notation'.

### feature-development #8

- **Natural language:** Add a browser viewer that serves scan reports (issue #77).
- **Command/action:** `gh pr create --title "feat: dss view serves scan reports in a browser"`
- **Context:** 'open the browser with a ... viewer' so users need not copy links manually.

### feature-development #9

- **Natural language:** Diagnose and repair apt sources with consent before consent-based uninstall (issue #79).
- **Command/action:** `gh pr create --title "feat: diagnose and repair apt sources with consent"`
- **Context:** Automatic package-registry repair (seq 5469) so cleaning can uninstall safely.

### feature-development #10

- **Natural language:** Add Pixi and Homebrew scan/clean rules (issue #82).
- **Command/action:** `gh pr create --title "feat: scan and clean Pixi and Homebrew installations"`
- **Context:** Extends manager coverage beyond apt/pip/npm.

### feature-development #11

- **Natural language:** Run dss in demo mode when no report is provided.
- **Command/action:** `captured in the umbrella issue body (gh issue create/edit) as a requested capability`
- **Context:** Requested at seq 5061; tracked as a capability in the umbrella rather than a single command.

## exploration (15 entries)


### exploration #1

- **Natural language:** Check which dev tools are installed and whether GitHub CLI is authenticated.
- **Command/action:** `which gh git node npm python3; gh auth status`
- **Context:** Environment orientation at the start of the audit.

### exploration #2

- **Natural language:** Check disk space on / and /home and the size of the Archive directory.
- **Command/action:** `df -h / /home; du -sh /home/konard/Archive`
- **Context:** Disk-space context for the audit and for deciding where to build.

### exploration #3

- **Natural language:** Look up the latest published version of disk-space-saviour on the npm registry.
- **Command/action:** `curl -s https://registry.npmjs.org/disk-space-saviour | python3 -c "import json,sys; ..."`
- **Context:** Registry check before installing the package.

### exploration #4

- **Natural language:** Fetch the disk-space-saviour GitHub repo page.
- **Command/action:** `webfetch https://github.com/link-foundation/disk-space-saviour`
- **Context:** Repo overview to understand the project before auditing.

### exploration #5

- **Natural language:** List all issues in disk-space-saviour with state and title via the GitHub API.
- **Command/action:** `curl -s https://api.github.com/repos/link-foundation/disk-space-saviour/issues?state=all | python3 -c "..."`
- **Context:** Issue inventory to see what is open/closed.

### exploration #6

- **Natural language:** Inspect common tool caches for cleanup candidates.
- **Command/action:** `ls ~/.cache/ms-playwright ~/.cache/Cypress ~/.cache/huggingface ~/go/pkg/mod ~/.gradle/caches ~/.rustup/toolchains`
- **Context:** Checks whether the scan misses common developer caches.

### exploration #7

- **Natural language:** Check whether process info is readable (permissions and hidepid).
- **Command/action:** `ls -ld /proc/1 /proc/1/fd; grep -i hidepid /proc/mounts`
- **Context:** Explains unreadable-process blockers in the scan.

### exploration #8

- **Natural language:** Check the Docker daemon version and disk usage.
- **Command/action:** `docker version --format '{{.Server.Version}}'; docker ps -a; docker system df`
- **Context:** Identifies Docker as a cleanup candidate.

### exploration #9

- **Natural language:** Search the dss source for how a feature is implemented.
- **Command/action:** `grep -rn "findDirs\|indexedDirs" src/`
- **Context:** Code discovery before making changes.

### exploration #10

- **Natural language:** Read a source file to understand its structure.
- **Command/action:** `read src/scanners/projects.js`
- **Context:** File reading via the read tool to ground changes.

### exploration #11

- **Natural language:** List the repo's workflows and docs directories.
- **Command/action:** `ls .github/workflows/; ls docs/`
- **Context:** Repo structure survey before CI or docs work.

### exploration #12

- **Natural language:** Check repo permissions and list the org's repositories.
- **Command/action:** `gh repo view link-foundation/disk-space-saviour --json name,viewerPermission; gh repo list link-foundation --limit 60`
- **Context:** Confirms write access and surveys related repos.

### exploration #13

- **Natural language:** Find the formal-ai binary on disk.
- **Command/action:** `find /home/konard -maxdepth 6 -type f -name formal-ai -executable`
- **Context:** Locates the build output after moving the repo.

### exploration #14

- **Natural language:** Move the formal-ai repository and temp work area to the Archive drive to free the main drive.
- **Command/action:** `bash /tmp/opencode-move.sh  # moves /tmp/opencode contents to ~/Archive and symlinks back`
- **Context:** 'put formal ai repository in ~/Archive ... delete it from main drive' (seq 27628); main drive was 99% full.

### exploration #15

- **Natural language:** Double-check how other Links Notation users on GitHub use it, and select best practices to apply to the repo.
- **Command/action:** `gh repo list link-foundation; gh api repos/$repo/git/trees/HEAD?recursive=1 | grep -Ei '\.(lino|lenv)$'`
- **Context:** 'Double check how other links notation users ... use that' (seq 13018).

## conversation-recording (5 entries)


### conversation-recording #1

- **Natural language:** Export this opencode session's messages from the local database.
- **Command/action:** `python3 sqlite3 query against ~/.local/share/opencode/opencode.db (session / session_message tables)`
- **Context:** Conversation capture so decisions and logs are not lost (seq 29131/44324).

### conversation-recording #2

- **Natural language:** Commit the conversation transcript to formal-ai's development log.
- **Command/action:** `write docs/development-log/2026-12-12-orchestration/raw/conversation-transcript.md`
- **Context:** Records key decisions and notes where they can be referenced later (seq 29131/44309).

### conversation-recording #3

- **Natural language:** Save the formal-ai and Qwen agent run logs into the development log.
- **Command/action:** `write raw/agent-run-*.json (batch-A, issue-1-e, js-test, t1, t2)`
- **Context:** Failure accumulation: record failed and successful runs for improvement (seq 30341/44294).

### conversation-recording #4

- **Natural language:** Write a README for the development log directory.
- **Command/action:** `write docs/development-log/2026-12-12-orchestration/README.md`
- **Context:** Indexes the development log so it is navigable.

### conversation-recording #5

- **Natural language:** Record the agent-run invocation commands in the development log.
- **Command/action:** `edit docs/development-log/2026-12-12-orchestration/formal-ai-agent-run.md`
- **Context:** Reproducibility: exact commands used to drive formal-ai.

## auth-setup (5 entries)


### auth-setup #1

- **Natural language:** Authorize GitHub CLI via the device-code flow.
- **Command/action:** `gh auth login  # device flow: open https://github.com/login/device and enter the code [code redacted]`
- **Context:** Auth needed to file issues; device code is ephemeral and redacted here.

### auth-setup #2

- **Natural language:** Check GitHub CLI auth status.
- **Command/action:** `gh auth status`
- **Context:** Verifies authentication before API calls.

### auth-setup #3

- **Natural language:** Set up global gh auth with no deleted tokens.
- **Command/action:** `env -u GH_TOKEN gh auth status  # confirm global auth without env override`
- **Context:** 'I need global auth, with no deleted tokens' (seq 1164).

### auth-setup #4

- **Natural language:** Use the stored gh auth token for API calls.
- **Command/action:** `export GH_TOKEN="$(gh auth token)"  # token value redacted`
- **Context:** API auth for issue/PR operations; actual token never recorded.

### auth-setup #5

- **Natural language:** Get the authenticated user's login.
- **Command/action:** `gh api user --jq '.login'`
- **Context:** Identity check during auth setup.

## research (8 entries)


### research #1

- **Natural language:** Look up GitHub's REST docs for sub-issues, issue types, and issue dependencies.
- **Command/action:** `webfetch https://docs.github.com/en/rest/issues/sub-issues, /issue-dependencies, /issue-types`
- **Context:** Modern issue-features research before marking issues (seq 919).

### research #2

- **Natural language:** Search for how to set issue types via the GitHub GraphQL API.
- **Command/action:** `websearch "GitHub GraphQL API set issue type mutation issueTypeId updateIssue"`
- **Context:** Finds the GraphQL mutation needed for issue types.

### research #3

- **Natural language:** Fetch the associative-tech-stack doc from formal-ai.
- **Command/action:** `webfetch https://raw.githubusercontent.com/link-assistant/formal-ai/main/docs/associative-tech-stack.md`
- **Context:** Links-notation spec that dss reports should follow (seq 5061).

### research #4

- **Natural language:** Fetch the links-notation and lino-objects-codec READMEs.
- **Command/action:** `webfetch raw READMEs of link-foundation/links-notation and link-foundation/lino-objects-codec`
- **Context:** Best-practice survey for Links Notation usage (seq 9244/13018).

### research #5

- **Natural language:** Check GitHub's service status.
- **Command/action:** `webfetch https://www.githubstatus.com/api/v2/status.json`
- **Context:** Rules out a GitHub outage when API calls fail (seq 25066).

### research #6

- **Natural language:** Look up opencode docs for agents, CLI/TUI, and the difference between Plan and Build mode.
- **Command/action:** `webfetch https://opencode.ai/docs/agents/, /cli/tui/  # plus load the opencode skill`
- **Context:** Answers 'switch from Plan to Build mode' (seq 32577); mode is switched by the user in the TUI.

### research #7

- **Natural language:** Search for a mirror of the mecab-jieba tarball.
- **Command/action:** `websearch "mecab-jieba-0.1.1.tar.gz download mirror lindera"`
- **Context:** Network-limited build workaround research (seq 27940).

### research #8

- **Natural language:** List available opencode models and providers.
- **Command/action:** `opencode models`
- **Context:** Model resolution debugging when the formal-ai provider was unavailable.

---
*Generated from the conversation transcript for the Formal AI NL→command teaching dataset. See `raw/teaching-dataset.jsonl` for the machine-readable version.*
