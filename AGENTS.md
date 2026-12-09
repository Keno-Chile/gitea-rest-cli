# Project instructions

This project is `gitea-rest-cli`, a CLI for the Gitea REST API v1.

- Use `node gitea.mjs <command>` to work with the API. Read
  `node gitea.mjs help` before you add new calls. Use `api <METHOD> <path>` for
  endpoints the CLI does not cover.
- Configuration comes from `.env` (`GITEA_URL`, `GITEA_TOKEN`). Never print the
  token and never commit `.env`.
- The token belongs to one Gitea user. Admin-only endpoints need an admin token;
  ask the user for one when a task needs it.
- Keep API paths without a leading slash.
- Keep the code dependency-free and compatible with Node 18.
- Do not put private server addresses, tokens, emails or user names in the
  tracked files. The repository is public.
