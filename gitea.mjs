#!/usr/bin/env node
// Gitea integration through the REST API v1.
// No dependencies: uses the native fetch of Node 18+.
//
// Configuration (environment variables, or a .env file next to this script):
//   GITEA_URL    Base URL of the Gitea server, e.g. https://gitea.example.com
//   GITEA_TOKEN  Personal access token (Settings -> Applications)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function loadEnv() {
  const file = path.join(HERE, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
loadEnv();

const BASE = (process.env.GITEA_URL || '').trim().replace(/\/+$/, '');
const TOKEN = (process.env.GITEA_TOKEN || '').trim();

function die(msg) {
  console.error('Error: ' + msg);
  process.exit(1);
}

function need(v, what) {
  if (!v || v === true) die('missing ' + what);
  return v;
}

function requireConfig(needToken = true) {
  if (!BASE) die('set GITEA_URL, e.g. GITEA_URL=https://gitea.example.com');
  if (!/^https?:\/\//i.test(BASE)) die('GITEA_URL must start with http:// or https://');
  if (needToken && !TOKEN) die('set GITEA_TOKEN (Gitea: Settings -> Applications -> Generate token)');
}

async function api(method, endpoint, body, opts = {}) {
  const url = endpoint.startsWith('http')
    ? endpoint
    : BASE + '/api/v1' + (endpoint.startsWith('/') ? endpoint : '/' + endpoint);
  const headers = { Accept: 'application/json' };
  if (TOKEN) headers.Authorization = 'token ' + TOKEN;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, { method, headers, body: payload });
  } catch (e) {
    die(`cannot connect to ${url}: ${e.message}`);
  }
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    if (opts.soft) return { softError: true, status: res.status, data };
    const msg = data && data.message
      ? data.message
      : (typeof data === 'string' && data ? data.slice(0, 300) : 'HTTP ' + res.status);
    die(`${method} ${endpoint} -> ${res.status}: ${msg}`);
  }
  return data;
}

function out(v) {
  console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
}

function qs(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== false && v !== true && v !== '') s.set(k, String(v));
  }
  const str = s.toString();
  return str ? '?' + str : '';
}

function parseArgs(args) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--') && a.length > 2) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else {
        flags[key] = next;
        i++;
      }
    } else pos.push(a);
  }
  return { pos, flags };
}

function repoPath(p) {
  const parts = String(p || '').split('/');
  if (parts.length < 2 || !parts[0] || !parts[1]) die('use owner/repo');
  return `/repos/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts.slice(1).join('/'))}`;
}

const encPath = (p) => String(p || '').split('/').map(encodeURIComponent).join('/');
const limit = (f) => Number(f.limit || 30);

function showIssue(i) {
  return `${i.pull_request ? 'PR ' : '#'}${i.number}  [${i.state}]  ${i.title}  (${i.user ? i.user.login : '?'})`;
}

function showRepo(r) {
  return `${r.full_name}  ${r.private ? '[private]' : '[public]'}  ${r.default_branch}  ${r.html_url}`;
}

const HELP = `Gitea integration (REST API v1)

Usage: gitea <command> [arguments] [--flags]
       node gitea.mjs <command> [arguments] [--flags]

Configuration (environment variables or .env next to this script)
  GITEA_URL     Base URL, e.g. https://gitea.example.com
  GITEA_TOKEN   Personal access token

System
  version                            Server version
  whoami                             User of the token
  config                             URL and token status

Users and organizations
  users [--query q] [--limit n]      Search users
  user <login>                       Show one user
  orgs                               Organizations of the user
  org-create <name> [--description d]

Repositories
  repos [--user login] [--limit n]   List repositories
  repo <owner/repo>                  Show a repository
  repo-create <name> [--private] [--description d] [--auto-init]
  repo-delete <owner/repo>
  branches <owner/repo>
  commits <owner/repo> [--limit n]

Issues
  issues <owner/repo> [--state open|closed|all] [--limit n]
  issue <owner/repo> <number>
  issue-create <owner/repo> --title "..." [--body "..."]
  issue-close <owner/repo> <number>
  issue-reopen <owner/repo> <number>
  issue-comment <owner/repo> <number> --body "..."
  labels <owner/repo>
  label-create <owner/repo> --name x [--color ff0000] [--description d]

Pull requests
  pulls <owner/repo> [--state open|closed|all]
  pr <owner/repo> <number>
  pr-create <owner/repo> --head branch --base branch --title "..." [--body "..."]
  pr-merge <owner/repo> <number> [--method merge|rebase|rebase-merge|squash|fast-forward-only]

Files and branches
  files <owner/repo> [--ref branch] [--path dir]
  file-get <owner/repo> <path> [--ref branch]
  file-put <owner/repo> <path> --file local|--content "text" --message "..." [--branch branch] [--new-branch new-name]
  file-delete <owner/repo> <path> --message "..." [--branch branch]

Search
  search-repos --query q [--limit n]
  search-issues --query q [--state open|closed|all] [--limit n]

Generic
  api <METHOD> <path> [json]         Direct call to /api/v1

Add --json to any command to print the raw API response.
API paths go without a leading slash (version, repos/...), because Git Bash
rewrites arguments that start with "/".
`;

const { pos, flags } = parseArgs(process.argv.slice(2));
const cmd = pos[0];
const args = pos.slice(1);

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(HELP);
  process.exit(0);
}

const jsonOut = flags.json === true;

async function main() {
  requireConfig(cmd !== 'version' && cmd !== 'config');

  switch (cmd) {
    case 'version': {
      const v = await api('GET', '/version');
      out(v.version || v);
      return;
    }
    case 'whoami': {
      out(await api('GET', '/user'));
      return;
    }
    case 'config': {
      console.log('URL: ' + (BASE || '(missing GITEA_URL)'));
      console.log('Token: ' + (TOKEN ? '(set, ***' + TOKEN.slice(-8) + ')' : '(missing GITEA_TOKEN)'));
      return;
    }
    case 'users': {
      const r = await api('GET', '/users/search' + qs({ q: flags.query || '', limit: limit(flags) }));
      const list = r.data || r;
      out(jsonOut ? list : list.map((u) => `${u.login}  (${u.is_admin ? 'admin' : 'user'})  ${u.email || ''}`).join('\n') || '(no users)');
      return;
    }
    case 'user': {
      out(await api('GET', '/users/' + encodeURIComponent(need(args[0], 'the login'))));
      return;
    }
    case 'orgs': {
      const list = await api('GET', '/user/orgs');
      out(jsonOut ? list : (list || []).map((o) => o.username).join('\n') || '(no organizations)');
      return;
    }
    case 'org-create': {
      out(await api('POST', '/orgs', {
        username: need(args[0], 'the name'),
        description: flags.description || '',
      }));
      return;
    }
    case 'repos': {
      let list;
      if (flags.user) {
        list = await api('GET', '/users/' + encodeURIComponent(flags.user) + '/repos' + qs({ limit: limit(flags) }));
      } else {
        const r = await api('GET', '/repos/search' + qs({ q: '', limit: limit(flags) }));
        list = r.data || [];
      }
      out(jsonOut ? list : list.map(showRepo).join('\n') || '(no repositories)');
      return;
    }
    case 'repo': {
      out(await api('GET', repoPath(args[0])));
      return;
    }
    case 'repo-create': {
      const r = await api('POST', '/user/repos', {
        name: need(args[0], 'the repository name'),
        description: flags.description || '',
        private: flags.private === true,
        auto_init: flags['auto-init'] === true,
      });
      out(jsonOut ? r : `Repository created: ${r.full_name} (${r.clone_url})`);
      return;
    }
    case 'repo-delete': {
      await api('DELETE', repoPath(args[0]));
      console.log('Repository deleted: ' + args[0]);
      return;
    }
    case 'branches': {
      const list = await api('GET', repoPath(args[0]) + '/branches');
      out(jsonOut ? list : list.map((b) => `${b.name}  ${b.commit && b.commit.id ? b.commit.id.slice(0, 8) : ''}`).join('\n'));
      return;
    }
    case 'commits': {
      const list = await api('GET', repoPath(args[0]) + '/commits' + qs({ limit: limit(flags) }));
      out(jsonOut ? list : list.map((c) => `${c.sha.slice(0, 8)}  ${c.commit.message.split('\n')[0]}  (${c.commit.author.name})`).join('\n'));
      return;
    }
    case 'issues': {
      const list = await api('GET', repoPath(args[0]) + '/issues' + qs({ state: flags.state || 'open', limit: limit(flags) }));
      const items = list.filter((i) => !i.pull_request);
      out(jsonOut ? items : items.map(showIssue).join('\n') || '(no issues)');
      return;
    }
    case 'issue': {
      out(await api('GET', repoPath(args[0]) + '/issues/' + need(args[1], 'the number')));
      return;
    }
    case 'issue-create': {
      const r = await api('POST', repoPath(args[0]) + '/issues', {
        title: need(flags.title, '--title'),
        body: flags.body || '',
      });
      out(jsonOut ? r : `Issue #${r.number} created: ${r.html_url}`);
      return;
    }
    case 'issue-close':
    case 'issue-reopen': {
      const r = await api('PATCH', repoPath(args[0]) + '/issues/' + need(args[1], 'the number'), {
        state: cmd === 'issue-close' ? 'closed' : 'open',
      });
      out(jsonOut ? r : `Issue #${r.number} -> ${r.state}`);
      return;
    }
    case 'issue-comment': {
      const r = await api('POST', repoPath(args[0]) + '/issues/' + need(args[1], 'the number') + '/comments', {
        body: need(flags.body, '--body'),
      });
      out(jsonOut ? r : 'Comment added: ' + r.html_url);
      return;
    }
    case 'labels': {
      const list = await api('GET', repoPath(args[0]) + '/labels');
      out(jsonOut ? list : list.map((l) => `${l.name}  #${l.color}`).join('\n') || '(no labels)');
      return;
    }
    case 'label-create': {
      const r = await api('POST', repoPath(args[0]) + '/labels', {
        name: need(flags.name, '--name'),
        color: (flags.color || 'cccccc').replace('#', ''),
        description: flags.description || '',
      });
      out(jsonOut ? r : `Label created: ${r.name}`);
      return;
    }
    case 'pulls': {
      const list = await api('GET', repoPath(args[0]) + '/pulls' + qs({ state: flags.state || 'open', limit: limit(flags) }));
      out(jsonOut ? list : list.map(showIssue).join('\n') || '(no pull requests)');
      return;
    }
    case 'pr': {
      out(await api('GET', repoPath(args[0]) + '/pulls/' + need(args[1], 'the number')));
      return;
    }
    case 'pr-create': {
      const r = await api('POST', repoPath(args[0]) + '/pulls', {
        head: need(flags.head, '--head'),
        base: need(flags.base, '--base'),
        title: need(flags.title, '--title'),
        body: flags.body || '',
      });
      out(jsonOut ? r : `Pull request #${r.number} created: ${r.html_url}`);
      return;
    }
    case 'pr-merge': {
      const r = await api('POST', repoPath(args[0]) + '/pulls/' + need(args[1], 'the number') + '/merge', {
        Do: flags.method || 'merge',
      });
      if (jsonOut) out(r);
      else console.log(!r || r.merged ? 'Pull request merged.' : 'Not merged: ' + (r.message || 'empty response'));
      return;
    }
    case 'files': {
      const list = await api('GET', repoPath(args[0]) + '/contents/' + encPath(flags.path) + qs({ ref: flags.ref }));
      const items = Array.isArray(list) ? list : [list];
      out(jsonOut ? items : items.map((f) => `${f.type === 'dir' ? 'd' : '-'} ${f.path}  ${f.size}`).join('\n') || '(empty)');
      return;
    }
    case 'file-get': {
      const r = await api('GET', repoPath(args[0]) + '/contents/' + encPath(need(args[1], 'the file path')) + qs({ ref: flags.ref }));
      if (Array.isArray(r)) die('the path is a directory; use files');
      out(Buffer.from(r.content || '', 'base64').toString('utf8'));
      return;
    }
    case 'file-put': {
      const name = need(args[1], 'the file path');
      if (flags['new-branch'] === true) die('--new-branch needs the name of the new branch');
      const content = flags.file && flags.file !== true
        ? fs.readFileSync(path.resolve(String(flags.file)))
        : Buffer.from(need(flags.content, '--content or --file'), 'utf8');
      const body = {
        content: Buffer.from(content).toString('base64'),
        message: need(flags.message, '--message'),
        branch: flags.branch || undefined,
        new_branch: flags['new-branch'] || undefined,
      };
      if (body.branch && body.new_branch) die('use either --branch or --new-branch, not both');
      const cur = await api('GET', repoPath(args[0]) + '/contents/' + encPath(name) + qs({ ref: flags.branch }), undefined, { soft: true });
      if (cur && !cur.softError && !Array.isArray(cur)) body.sha = cur.sha;
      const r = await api(body.sha ? 'PUT' : 'POST', repoPath(args[0]) + '/contents/' + encPath(name), body);
      out(jsonOut ? r : `File ${body.sha ? 'updated' : 'created'}: ${r.content ? r.content.path : name} (commit ${r.commit ? r.commit.sha.slice(0, 8) : '?'})`);
      return;
    }
    case 'file-delete': {
      const name = need(args[1], 'the file path');
      const cur = await api('GET', repoPath(args[0]) + '/contents/' + encPath(name) + qs({ ref: flags.branch }));
      if (Array.isArray(cur)) die('the path is a directory');
      await api('DELETE', repoPath(args[0]) + '/contents/' + encPath(name), {
        sha: cur.sha,
        message: need(flags.message, '--message'),
        branch: flags.branch || undefined,
      });
      console.log('File deleted: ' + name);
      return;
    }
    case 'search-repos': {
      const r = await api('GET', '/repos/search' + qs({ q: need(flags.query, '--query'), limit: limit(flags) }));
      out(jsonOut ? r.data : (r.data || []).map(showRepo).join('\n') || '(no results)');
      return;
    }
    case 'search-issues': {
      const list = await api('GET', '/repos/issues/search' + qs({ q: need(flags.query, '--query'), state: flags.state || 'all', limit: limit(flags) }));
      out(jsonOut ? list : list.map((i) => `#${i.number}  [${i.state}]  ${i.title}  ${i.repository ? i.repository.full_name : ''}`).join('\n') || '(no results)');
      return;
    }
    case 'api': {
      const method = need(args[0], 'the HTTP method').toUpperCase();
      const endpoint = need(args[1], 'the path');
      let body;
      if (args[2]) {
        try {
          body = JSON.parse(args[2]);
        } catch {
          die('the third argument must be valid JSON');
        }
      }
      out(await api(method, endpoint, body));
      return;
    }
    default:
      console.error(`Unknown command: ${cmd}\n`);
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((e) => die(e.message));
