# The Amplify skill, and what it changed

Installed on 23 December 2026 with AWS CLI 2.44.7, before the first line of the backend:

```
$ aws agent-toolkit add-skill --skill-name aws-amplify
  Installed aws-amplify (v3) to Claude Code — ~/.claude/skills.
```

Claude Code read the skill's pages as it worked. What they said, and where it went:

| The skill (v3) | What it says | In this repository |
|---|---|---|
| `backend-start.md` | Begin with `aws amplifygen3 local init --type fullstack` | [`amplify.jsonc`](../amplify.jsonc) and [`migrations/`](../migrations) come from it |
| `core-routes.md` | A single-page app needs `"spa_fallback": "/index.html"`, never a `/*` route, which also answers scripts with HTML | [`amplify.jsonc`](../amplify.jsonc). A gift link opened directly works |
| `backend-auth-grants-rls.md` | `security definer` skips row level security. Never add it to silence `permission denied` | Both tables have row level security on, no policies and no grants |
| `backend-auth-policies.md` | For something public over private rows, return only what may be public from a definer function in `public`, with an empty `search_path` | The five gift functions in [`migrations/`](../migrations). Each checks a token and returns one strip or a count |
| `SKILL.md`, rule 5 | The publishable key is for clients, inlined at build. What bypasses row level security stays on the server, never in `VITE_*` | [`vite.config.ts`](../vite.config.ts) passes the address and the publishable key with `define`. There is no secret key anywhere |
| `backend-environments.md` | On the free plan a backend nobody uses for 7 days is paused | Making, sewing and hearing pieces never touch the backend. We open a gift every three days while the contest runs |

One thing it does not offer changed the design: the backend has no scheduled jobs, so forgotten gifts are swept out when a new one is left.
