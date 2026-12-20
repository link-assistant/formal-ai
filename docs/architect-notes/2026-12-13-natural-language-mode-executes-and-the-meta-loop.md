# Natural language mode executes tasks, and the meta-loop development process

Source: the architect's 2026-12-13 instructions in opencode session
`ses_d9e360a5bffeaaCX0UvsvCr0bx`, while driving the full requirements audit
through natural language mode (`$`/`s`) across the three pull requests —
start-command #291, formal-ai #1710, disk-space-saviour #95. The architect's
words are quoted verbatim; nothing is reworded.

> You do s/$ execution first, only if they fail you do manual bash commands.

> We keep collecting dataset.

> And keep fixing everything that blocks us.

> You keep executing all commands via $/s first. Only when fail, you first fix
> start-command interface issues, once these fixed you go and fix Formal AI to
> be less gapped compared to Qwen subagent. I tired to repeat.

> We do it meta - even while we fixing start-command and formal ai itself we
> still collect all the dataset. But you can do fixes later if you already
> fixing something.

> Meaning while you do one fix you still collect the dataset, but afer you
> finished dataset you do next batch of fixes.

> We do that until Formal AI is fully stabilized and is capable not worse than
> Qwen on coding tasks on these 3 pull request.

> Make sure that is recordered in architect notes in Formal AI, as well as fresh
> version of this conversation. And we also have small summary on how we do
> development.

> You execute s/$ with data collection formal ai pull request at exactly all
> commands even while doing fixes.

> No manual bash commands unless $/s failed.

> reading, editing, all bash, every tool call, everything must be replaced with
> $/s, you understand?

> Yes, even repairs. You just accomulate data failuers and batches and once you
> current fixing is done you take next batch, during each batch you continue to
> accumulate the data, always, no exception. First try $/s command, only if it
> fails we fallback to manual actions. That is our main and the only goal.

> Record our development guidelines in all 3 repositories (their pull requests)
> and architect notes in Formal AI and continue. That also using s/$ commands.

## What changed

Natural language mode now **executes** tasks, not only describes them. In the
start-command repository (`$`/`s`), a configured agent target receives the task
with the agentic tool set advertised (`read_file`, `write_file`,
`run_shell_command`); Formal AI plans tool calls, the client executes them in
the working directory, feeds the results back, and loops until the target stops
planning or the round cap is reached. Every round, every planned call, and every
executed result is logged byte-exact. The CLI reports the client-side execution
record — the truth about what actually ran — independent of the target's final
narrative.

This continues the 2026-12-12 note
([Orchestrate Formal AI to deliver the dss requirements](2026-12-12-orchestrate-formal-ai-to-deliver-the-dss-requirements.md))
and its natural-language-mode addendum: the operational mode is now execution,
with the dataset as the backlog.

## The development process (how we do development)

The meta-loop, stated so it is not lost:

1. **`$`/`s` first — for everything.** Reading, editing, every shell command,
   every tool call, and the repairs themselves are expressed as natural-language
   tasks and run through `$`/`s`. The orchestrator does not call its own
   read/edit/write/shell tools for the work.
2. **Manual fallback only when `$`/`s` fails**, and the failure is logged, not
   hidden. The fallback is temporary: it unblocks the task while the gap that
   caused it is fixed, so the next `$`/`s` attempt succeeds.
3. **Always accumulate the dataset, no exception.** Every `$`/`s` run — success
   or failure — is logged byte-exact into `natural-language-data/` and committed
   into the formal-ai pull request. Failed runs are the backlog, not noise.
4. **Batches.** Finish the current fixing batch, then take the next. Collection
   runs continuously *throughout* each batch; we do not alternate between
   collecting and fixing.
5. **Fix order.** When `$`/`s` fails, fix the start-command interface first, then
   fix Formal AI to be less gapped compared to the Qwen subagent.
6. **The only goal.** Formal AI fully stabilized and **not worse than Qwen on
   coding tasks**, across the three pull requests.

## State when this was written

The execution engine is wired and proven: with `agentTargets` enabled, Formal AI
emits `tool_calls`, the client executes them, and files are created and read back
in the working directory. The dataset captures the remaining Formal AI gaps,
which are the next batches:

- **Early answer from an exploratory result.** The planner ran `pwd`/`ls`, then
  answered from that result instead of doing the multi-step task. A
  task-restating continuation nudge in the client loop makes the planner keep
  planning (start-command interface fix, landed this batch).
- **Over-capture into `write_file`.** The planner put the task text into the
  file content instead of the requested content (`step-one.txt` held the task
  sentence, not `step one complete`).
- **Content flattening.** Multi-line content is flattened onto one line, so
  `$`/`s` cannot yet produce accurate multi-line files — the manual fallback was
  used to record these notes.
- **Repeated-action loop.** The planner re-read the same file three times instead
  of progressing to the next step, then bailed ("Repeated action stopped after 3
  attempts").
- **Task formalization failure.** Some phrasings route to the unknown handler
  ("I cannot answer that from local links rules yet") and never attempt the tool
  call.
- **Misnarration.** A successful read/write is narrated as "The command failed:
  … exited with code 0".

Each of these is a confirmed gap with a byte-exact capture under
[`docs/development-log/2026-12-12-orchestration/raw/natural-language-data/`](../development-log/2026-12-12-orchestration/raw/natural-language-data/),
and each is a backlog item to close so the next `$`/`s` attempt succeeds.

## The conversation log

Every conversation captured while orchestrating — Formal AI successes, Formal AI
failures, and the Qwen double-check runs — is preserved in full under
[`docs/development-log/2026-12-12-orchestration/`](../development-log/2026-12-12-orchestration/),
with the byte-exact `$`/`s` captures under its `raw/natural-language-data/`
directory and the session transcript in `raw/`. Nothing is summarised away, so
any detail can be referenced when improving the meta algorithm.