# The Amplify skill, and what it changed

Installed on 23 December 2026 with AWS CLI 2.44.7:

```
$ aws agent-toolkit add-skill --skill-name aws-amplify
  Installed aws-amplify (v3) to Claude Code — ~/.claude/skills.
```

What followed from it:

- `aws amplifygen3 local init --type fullstack` scaffolded `amplify.jsonc` and `migrations/`.
- `spa_fallback` rather than a `/*` route, which would have answered the scripts with HTML too.
- Vite `define` for the backend's address and publishable key, so neither needs a `VITE_` variable or a second deploy.
- Its rule against `security definer` as a shortcut around permissions. It allows a definer function in `public` that returns only what may be seen, with `search_path` empty and `execute` granted to the one role that needs it. The five gift functions are written to that pattern, and the tables stay closed.
- No scheduled jobs exist on the backend, so forgotten gifts are swept out when a new one is left.
