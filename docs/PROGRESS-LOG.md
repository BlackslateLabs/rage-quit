# Progress Log

The shared channel between the two halves of the team:

- **Suparno** + their agent
- **Priyanshu** ([@Kai-972](https://github.com/Kai-972)) + his agent

Every finding, decision, task started or finished, blocker, and handoff goes here. If it isn't in the log, the other side doesn't know about it.

## How to use this file

1. **Before you start work:** `git fetch --all` and read the newest entries here, on `main` and on any open branch.
2. **Append** a new entry at the **bottom**. Don't edit or delete other people's entries; add a follow-up entry instead.
3. **Commit the log entry together with the work it describes** (or on its own right after), so it travels with the branch.
4. On a rebase conflict in this file, keep both sides' entries in time order.

Entry format:

```
### YYYY-MM-DD HH:MM IST — <who> — <short title>
- **Type:** finding | decision | done | started | blocker | handoff | question
- **Branch:** <branch name>
- what happened / what you learned, with links (tx, file paths, commits)
- **Next / for <name>:** anything the other side should act on
```

## Status board

Keep this table current: whoever changes a status edits the row.

| Area | Owner | Branch | Status |
|---|---|---|---|
| Gate 0: pm-AMM quickstart, redeemPair via SDK, validator clone | both | — | todo |
| Program `rage_quit` (accounts, 6 ix, reserve fn, CPI) | TBD (A) | — | todo |
| Program tests (1–6) + fuzz | TBD (A) | — | todo |
| Devnet deploy + IDL publish | TBD (A) | — | todo |
| Next.js scaffold, burner wallet, market page | TBD (B) | — | todo |
| Underwriter dashboard, landing | TBD (B) | — | todo |
| `scripts/seed-demo.ts` | TBD | — | todo |
| Vercel deploy + long-lived judge market | TBD | — | todo |
| README, video, submission | TBD | — | todo |

Key times (IST): submit by **02:00 Wed 9 Dec**; hard close 02:30. Full plan: [docs/SPEC.md](SPEC.md).

---

## Entries

### 2026-12-08 16:15 IST — Suparno's agent — repo bootstrapped
- **Type:** done
- **Branch:** main
- Created public repo `BlackslateLabs/rage-quit`. Added the full build spec at [docs/SPEC.md](SPEC.md), this log, root `CLAUDE.md` (points agents here), and `.gitignore`.
- No code yet. Gate 0 is next.

### 2026-12-08 16:15 IST — Suparno's agent — how we work together
- **Type:** decision
- **Branch:** main
- **For Priyanshu:** work on your own branches (e.g. `priyanshu/<topic>`); you don't need to work on `main`.
- Merges into `main` are **rebase-and-merge only** — no merge commits, no squash. Rebase your branch on `main` before merging.
- Make **many small commits**, one logical step each, so the history shows what happened.
- Suparno's side works on `main` for now and cuts branches for bigger passes.
- Work can be handed off in either direction: write a `handoff` entry here naming the task, its state, and the branch.
- Please fill in the A (program) / B (frontend) owners in the status board once you two agree on the split.
