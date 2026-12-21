# Boxophil (formerly Loan some, before that Loaner)

Invite-only app for lending things to friends. Spec: `docs/brief.md`. Read it before changing anything.

## Stack

- TypeScript, Node >= 22.5 (uses `node:sqlite`), run with `tsx`.
- Mobile-first PWA served as static files from `public/`.
- Minimal dependencies. Do not add a dependency unless there is no reasonable alternative.
- npm scripts: `start`, `dev`, `build`, `typecheck`, `test`, `test:ui`.

## Gate

Do not run `scripts/check.sh` or the full `npm run test:ui`: the dispatching bot runs the full check after your session, once, on the shared lock. Your verification, in the foreground: `npm run typecheck && npm test` (fix every failure), then each UI spec you added or changed and each spec that covers a file you changed, one file at a time (`npx tsx --test test/ui/<name>.spec.ts > /tmp/opencode/ui-$(basename "$PWD").out 2>&1; echo exit=$?`). To find the specs that cover a change, search `test/` and `test/ui/` with the grep tool for every route, visible label, element id and exported function you changed or removed, and run the matching specs: at most 10 distinct spec files per session, the ones you added or changed first, then the most direct ones. Update every matching spec, but list the ones you didn't run under "not run" in your report: the full check runs them. When you change a default (landing route, tab name, initial state), expect specs that assumed the old default and fix them in the same change. Report what those commands actually printed, and list the specs you ran.

## Where the checks run

- Local gate, after the opencode session: `scripts/check-container.sh` on the bot's Team Computer (about 7 minutes: ci 15 s, typecheck 5 s, 543 unit tests 20 s, 153 UI specs about 5 min). It runs `scripts/check.sh` in `mcr.microsoft.com/playwright:v1.64.1-noble` on a clean export of HEAD, so it uses the same Chrome every time. The dispatching bot runs it once per commit, detached with `setsid`, and the result is the `exit N` line in the out file; a file without that line is no result, not a pass. opencode never runs it (see Gate).
- Second check: GitHub Actions `check` (`.github/workflows/check.yml`) runs `scripts/check.sh` on every PR and on main. A PR merges only when both are green.
- A failure that shows up on only one of the two is not "flaky" until it has failed and passed again on the same commit in that same place.

## Screens you changed

Specs check behavior, not layout, so they miss clipped, misplaced or squashed parts. If you changed what a screen looks like, look at it before you report done. Write a shot script at `test/ui/screenshots/<name>.shot.ts` (gitignored, outside the `test:ui` glob) that reuses `useLoaner` from `test/ui/harness.ts` with fake data, and run it with `npx tsx --test test/ui/screenshots/<name>.shot.ts`. Save `page.screenshot({ path, scale: "css" })` of each changed screen, in every variant the task names (each size, state, light and dark if colors changed), to `/tmp/opencode/shots/<branch-name>/`. Open them one at a time with the read tool and check: nothing clipped or cut off, no unexpected gaps, each part where the design or mock puts it, small shapes still readable. Fix and retake before reporting done, and list the shot paths in your report.

## Version

- If you change any file under `public/`, bump the service worker version: `const VERSION` and the `// loaner-vN` comment in `public/sw.js`, plus the version asserts in `test/whats-new.test.ts`. Without the bump, installed apps keep serving the old cached files.
- Use the version the task gives you. If it gives none, take main's version + 1 and check open PRs first: `for n in $(gh pr list --state open --json number -q '.[].number'); do gh pr diff $n | grep -E '^\+const VERSION'; done`. Go above the highest one. Say the version you took in your report.

## Scope

v1 is what `docs/brief.md` lists under "In v1". No payments, deposits, ratings, maps or public listings. A suggested donation is display only; the app never touches money.

## Workflow

- Work on a feature branch and open a PR. Never push to `main` after the initial commit. Never merge.
- Fake data only in tests and screenshots.

## Working principles

- Goal first: every PR description starts with the goal in one sentence.
- Make the smallest change that meets the goal. Remove dead weight before adding anything.
- For a bug, write the failing test first, then the fix.
- Fix root causes: find the first place it went wrong and fix it there. After two fixes that share one premise, test the premise.
- Prove it against the real app (screenshots, e2e), not "it compiles". Test behavior, not implementation.
- Before the PR: strip junk from the diff (needless comments, dead code, AI tone) and check what else the change could break.
- After the PR: watch it until it merges. Keep CI green, fix failing CI, resolve conflicts, answer review comments.
- PR text and reports are short and plain, with no filler.

## Tools

- Search code and logs with the grep tool, find files with the glob tool, view files with the read tool (use offset/limit for long logs). Do not use `cat`, `sed -n`, `head`, `tail`, `grep`, `rg` or `ls -R` in bash to read or search files. Trimming a command's own output (`npm test 2>&1 | tail`) is fine.
- Bash is for running commands (npm scripts, git). Not `scripts/check.sh`: see Gate. Do not probe the permission rules with dummy commands (`python3 -c`, empty `cat >` heredocs).
- Change files only with the edit and write tools, including bulk renames: grep for every hit, then edit each file. Never write files from bash: no `sed -i`, `perl -i`, python or node scripts, heredocs or `>` redirects into the repo.
- To compare against base, never `git stash` (it takes the user's uncommitted files with it). Use `git diff main...HEAD`, or check out main in a throwaway worktree: `git worktree add /tmp/opencode/base main`, then `git worktree remove /tmp/opencode/base`.
- Do not call a failure "pre-existing on base" from a host run: the host browser renders fonts differently, so layout specs like `labels.spec.ts` can fail on the host and pass in the container. Report it as "fails on host, base not checked in the container". Only the container check decides.

## Safety

- Never commit secrets: no `.env`, tokens, recovery codes, VAPID private keys, or database files.
- No deploys, hosting, or real user data.

## Style

- Never use em dashes in code comments, copy, commits, or PR text.
- Mobile first. Keep things small and readable.
