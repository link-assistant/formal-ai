# Repository link-foundation/start. Run gh api repos/link-foundation/start/commits/4fc3e23/check-runs --jq '.check_runs[] | {name, status, conclusion}' and report the output exactly. Then for each workflow run associated with that commit, report its id, name, status and conclusion using gh api. Do not fabricate; report exactly what the API returns. Do not watch or wait; just report the current state.

```text
Repository link-foundation/start. Run gh api repos/link-foundation/start/commits/4fc3e23/check-runs --jq '.check_runs[] | {name, status, conclusion}' and report the output exactly. Then for each workflow run associated with that commit, report its id, name, status and conclusion using gh api. Do not fabricate; report exactly what the API returns. Do not watch or wait; just report the current state.
```
