# gitea-rest-cli

[![CI](https://github.com/Keno-Chile/gitea-rest-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/Keno-Chile/gitea-rest-cli/actions/workflows/ci.yml)

Small command-line tool for the Gitea REST API v1. No dependencies: it needs
only Node.js 18 or newer.

Use it to work with repositories, branches, commits, issues, labels, pull
requests, files and search from a terminal or a script.

## Install

The package is on npm. It has no dependencies.

```bash
npm install -g gitea-rest-cli   # adds the gitea-rest-cli command to your PATH
```

Or run it without installing:

```bash
npx gitea-rest-cli version
```

From the sources:

```bash
git clone https://github.com/Keno-Chile/gitea-rest-cli
cd gitea-rest-cli
npm link        # optional: adds the gitea-rest-cli command to your PATH
```

## Configure

Set two environment variables:

```bash
export GITEA_URL=https://gitea.example.com
export GITEA_TOKEN=<your token>
```

You can also copy `.env.example` to `.env` next to `gitea.mjs`.

Create a token in Gitea: **Settings -> Applications -> Generate token**, or:

```bash
node gitea.mjs api POST users/<you>/tokens '{"name":"cli","scopes":["all"]}'
```

`GITEA_URL` must not end in `/`. The tool adds `/api/v1` itself.
Permissions follow the token owner: commands that need an administrator fail
with a normal account.

## Usage

```bash
node gitea.mjs help
```

Examples:

```bash
node gitea.mjs version
node gitea.mjs whoami
node gitea.mjs users --query alice

# Repositories
node gitea.mjs repos --user alice
node gitea.mjs repo-create demo --private --auto-init
node gitea.mjs branches alice/demo

# Issues
node gitea.mjs issue-create alice/demo --title "Login fails" --body "Details"
node gitea.mjs issues alice/demo --state all
node gitea.mjs issue-comment alice/demo 1 --body "Checked"
node gitea.mjs issue-close alice/demo 1

# Files (commits through the API)
node gitea.mjs file-put alice/demo README.md --content "# Demo" --message "Update README"
node gitea.mjs file-get alice/demo README.md
node gitea.mjs files alice/demo

# Branches and pull requests
node gitea.mjs file-put alice/demo docs/branch.md --content "hi" --message "New branch" --new-branch feature
node gitea.mjs pr-create alice/demo --head feature --base main --title "Merge feature"
node gitea.mjs pr-merge alice/demo 1

# Search
node gitea.mjs search-repos --query demo
node gitea.mjs search-issues --query login

# Any other API endpoint
node gitea.mjs api GET version
node gitea.mjs api GET repos/alice/demo
node gitea.mjs api POST repos/alice/demo/issues '{"title":"Direct"}'
```

Add `--json` to any command to print the raw API response.

## Notes

- API paths go without a leading slash (`version`, not `/version`), because
  Git Bash on Windows rewrites arguments that start with `/`.
- `file-put` needs `--new-branch <name>` to create a branch, and
  `--branch <name>` to write into an existing branch. Do not use both.
- The tool stops with a clear message when `GITEA_URL` or `GITEA_TOKEN` is
  missing.

## Tests

`test/e2e.sh` starts a temporary Gitea in Docker, creates an admin user and a
token, runs the CLI commands against it, and removes the container. No server
and no token of your own is needed.

```bash
bash test/e2e.sh              # port 3000
PORT=13000 bash test/e2e.sh   # another port
KEEP=1 bash test/e2e.sh       # keep the container for debugging
IMAGE=gitea/gitea:1.25 bash test/e2e.sh
```

Needs Node 18 or newer and Docker. GitHub Actions runs the same script on Node
18, 20 and 22 (`.github/workflows/ci.yml`).

## Release

GitHub Actions publishes the package to npm when you push a version tag. It
uses npm [trusted publishing](https://docs.npmjs.com/trusted-publishers):
GitHub gives the run a short-lived identity, and npm trusts this repository and
this workflow. There is no npm token and no secret to rotate, and you do not
need `npm login` on your computer. npm adds provenance automatically, so npm
shows that the package comes from this repository.

One time, on npmjs.com open the package -> **Settings** -> **Trusted
publishing** -> **Add trusted publisher** -> **GitHub Actions** and fill these
fields:

| Field | Value |
| --- | --- |
| Organization or user | `Keno-Chile` |
| Repository | `gitea-rest-cli` |
| Workflow filename | `publish.yml` |
| Environment name | leave empty |
| Allowed actions | check **npm publish** |

npm does not check these fields when you save them. A wrong value only shows up
at publish time, as the error `ENEEDAUTH` or `E404`, so copy them exactly. The
first publish must run within 2 days after you save the publisher.

After one release works, open **Settings** -> **Publishing access**, select
**Require two-factor authentication and disallow tokens** and save. Trusted
publishers still work; old tokens stop working.

To release a version:

```bash
npm version patch                    # or minor / major
npm version                          # shows the new version
git push github main --follow-tags   # pushes the commit and the tag
```

`.github/workflows/publish.yml` runs on tags that start with `v`. It stops when
the tag name and the `version` in `package.json` do not match, or when the npm
version in the run is older than 11.5.1. Then it runs `npm publish --access
public` with the OIDC identity of the run.

## Credits

Buffy, the Freebuff AI coding agent, designed and wrote this tool, its tests
and its release flow. Rodrigo Susi had the idea, asked for the tool and owns
the project.

## License

MIT. See `LICENSE`.
