# Development

## Setup (Windows)
1. Install PHP 8.4.1 or newer. Project docs name Laragon's `C:\laragon\bin\php\php-8.4.26-Win32-vs17-x64`; that exact
   folder does not exist on every machine (some have only 8.4.5). The `php` on PATH may be an older version, so use the
   full path or put 8.4 first on PATH. See "Which PHP is used" below.
2. Install Node `^20.19.0 || >=22.12.0` (the `engines` field in `package.json`; Vite 8 needs it). The JS tests need
   more: Vitest 5 supports Node 22 (22.12 or later), 24 and 26 or later (its `engines`; not 23 or 25), and the e2e
   fixtures need `node:sqlite` without a flag (22.13 or later). Use Node 22 (22.13 or later), 24 or 26.
3. `composer install`, then `npm ci --ignore-scripts=false`. The repo's `.npmrc` sets `ignore-scripts=true`, so the flag
   is what lets Electron's postinstall download its binary. Use `npm install --ignore-scripts=false` only when you
   change dependencies.
4. `npm run build` to create the pages in `public/build` (see "Frontend build").
5. Register the ZKTeco SDK once, as administrator: `sdk\register-sdk.bat` (or the **Register SDK** button in the
   app). The bridge is prebuilt at `bridge\zkbridge.exe`; rebuild with `bridge\build.bat` after editing
   `bridge\ZkBridge.cs`.

### Which PHP is used
- **`scripts\validate.ps1`:** the `-Php <path>` argument, then the `PHP_BIN` environment variable, then the newest
  `php-8.4+` folder under `C:\laragon\bin\php`. A `-Php` or `PHP_BIN` path that does not exist falls through to the
  Laragon search. With no PHP found the script exits with code 2; an existing PHP below 8.4.1 (for example the 7.3 one)
  is not skipped: the script stops with exit code 2.
- **Electron (`npm start`):** `php\php.exe` next to the app, then `%PHP_BINARY%`, then the newest x64 `php-8.x` folder
  under `C:\laragon\bin\php`.
- **`scripts\stage.ps1` (and so `npm run dist`):** the `-PhpDir <folder containing php.exe>` parameter if it
  is given and contains `php.exe`; otherwise the newest `php-8.4+` folder under `C:\laragon\bin\php` (same search as
  `validate.ps1`). It prints "Using PHP from <folder>" and throws if none is found. `-PhpDir` is an optional override, for
  example `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stage.ps1 -PhpDir <folder>`. `npm run stage` and
  `npm run dist` pass no argument, so they find PHP automatically. Read from the script, not run end to end.
- **`npm run test:e2e`:** plain `php` from PATH (see below).

## Run
```
npm run build
npm start
```
`npm start` needs `public/build`; without it every page fails with a missing Vite manifest error.

Data lives in `storage\desktop` (SQLite database, `app.key`, saved payroll password, logs). Delete that folder to
start from scratch.

### Preview without Electron
Serve with the same settings the shell uses (`DB_DATABASE`, `APP_KEY`, `SESSION_DRIVER=file`, `CACHE_STORE=file`,
`LARAVEL_STORAGE_PATH`) and start the server **with the desktop ini**, with `public` as the working directory
(Laravel's `server.php` router needs it). `electron/main.js` (`startLaravel`) shows the exact arguments:

```
php -c <repo>\desktop\php.ini -d extension_dir=<php folder>\ext -S 127.0.0.1:8000 -t . <repo>\vendor\laravel\framework\src\Illuminate\Foundation\resources\server.php
```

> **Warning:** a hand-started `php -S` **without** `-c desktop/php.ini` ignores `LARAVEL_STORAGE_PATH` for sessions and
> the cache. Found by frontend QA with a scratch server (device actions stayed "running"). Cause, read from the code
> (not reproduced): Laragon's `php.ini` sets `variables_order = "GPCS"`, so `$_ENV` is empty, and Laravel's
> `Application::storagePath()` reads `LARAVEL_STORAGE_PATH` only from `$_ENV` or `$_SERVER`; sessions and the file
> cache then use the repo's `storage\`. `desktop/php.ini` does not set `variables_order`, so PHP's default (`EGPCS`)
> applies. Electron always passes the ini, so `npm start` and the packaged app are not affected. Always include
> `-c desktop/php.ini` when you start the server yourself. (The e2e config starts `php -S` without it on purpose: it
> uses cookie sessions and an array cache, so it does not depend on the storage path.)

Pages that need `window.hierSync` (password, test connection, push range) only work inside the Electron window.

## Frontend build
The Devices page is Vue 3 + Inertia 3 + Tailwind 4, bundled by Vite 8 (`vite.config.js`). Everything is a
**devDependency**: the installer ships only the built files.

| Command | What it does |
|---|---|
| `npm run build` | `vite build`: writes `public/build` (manifest plus hashed assets). Must succeed before staging. |
| `npm run dev:ui` | `vite`: dev server with hot reload. It writes `public/hot`, and Laravel then loads assets from the dev server; stop it before running Electron or building for release. |
| `npm run test:unit` | Vitest + Vue Test Utils + jsdom, specs in `tests/js/`. |
| `npm run test:e2e` | Playwright against the real app, see below. |

`public/build` and `public/hot` are git-ignored. `resources/js/app.js` is the single Vite entry; pages live in
`resources/js/Pages`, shared pieces in `resources/js/Components`, composables in `resources/js/Composables`, plus
`resources/js/layouts` and `resources/js/utils`. Fonts are served from `public/fonts` (the app is offline). Branding
source art is in `resources/branding` and is imported at build time only (it is not shipped).

### End-to-end tests
`npm run test:e2e` (`playwright.config.mjs`) starts `php -S` on port 8765 (change with `E2E_PORT`) against a **scratch**
SQLite database in `%TEMP%\hier-sync-e2e` (created and seeded with three devices by `tests/e2e/global-setup.mjs`). It
never touches `database\database.sqlite` or Electron's user data, and it uses a throwaway `APP_KEY`. Device status and
action endpoints are mocked in the browser, so no terminal is needed. Requirements:
- Node 22.13 or newer: the fixtures use `node:sqlite`, which works without a flag from 22.13.0 and 23.4.0, for the
  settings the tests change in the scratch DB. Node 26 was used.
- **PHP 8.4 first on PATH** (the config and the setup script call plain `php`; on some machines the `php` on PATH is 7.3).
- Microsoft Edge installed (`channel: 'msedge'`, no browser download).
- A built `public/build` (`npm run build`).

## Environment variables
Set by `electron/main.js` for the server and every `artisan` child (`laravelEnv`). When you run PHP by hand, the
"Default when unset" column applies.

| Variable | Set by Electron | Default when unset | Use |
|---|---|---|---|
| `APP_TIMEZONE` | `Asia/Manila` | `Asia/Manila` (`config/app.php`) | Application timezone for dates stored by Laravel and sent to the page. See [ARCHITECTURE.md](ARCHITECTURE.md#timezone). |
| `APP_VERSION` | `app.getVersion()` | `version` from `package.json` (`config/app.php`) | Version shown in the sidebar and sent in the `User-Agent`. |
| `SESSION_LIFETIME` | `10080` (minutes, 7 days) | `120` (`config/session.php`) | Session length, so a window left open does not expire into a 419. |
| `INERTIA_SSR_ENABLED` | `false` | `true` (Inertia package config) | Client-side rendering only; no SSR server is ever called. Set `false` when running by hand too. |
| `SESSION_DRIVER` | `file` | `database` (`config/session.php`) | |
| `CACHE_STORE` | `file` | `database` (`config/cache.php`) | Cross-process cache: required for the device locks and action state. |
| `DB_CONNECTION` | `sqlite` | `sqlite` (`config/database.php`) | |
| `LARAVEL_STORAGE_PATH` | `<data folder>\storage` | none (repo `storage\`) | Writable storage in the user profile (see the warning above). |
| `DB_DATABASE`, `APP_KEY`, `APP_ENV`, `APP_DEBUG`, `QUEUE_CONNECTION` | per `main.js` | | As before. |
| `HIER_PUSH_PASSWORD` | only for `artisan` children | none | Payroll password handed over by Electron. Never write it to a file. |

## Staging and the installer (`scripts\stage.ps1`)
`npm run dist` runs `npm run stage` and then electron-builder. The stage script, in order:
1. Runs plain `npm ci` and `npm run build` in the repo and stops if `public\build\manifest.json` was not created.
   Because of `.npmrc` (`ignore-scripts=true`) this `npm ci` replaces `node_modules` without Electron's binary: run
   `npm ci --ignore-scripts=false` again before the next `npm start` (read from the script and `.npmrc`, not run).
2. Rebuilds `build-stage\`, copying the app with robocopy. **Excluded folders:** `node_modules`, `php`, `dist`,
   `build-stage`, `.git`, `tests`, `desktop-data`, `.team`, `.claude`, the root `build` (installer icons and
   `after-pack.js`; `public\build` is **not** excluded), `resources\branding`, `public\hot`, `storage\desktop`,
   `storage\logs`, `sdk\x86` and `vendor`. **Excluded files:** `.env`, `database.sqlite`, `*.pdf`, `README-DESKTOP.md`,
   `package-lock.json`, `.mcp.json`, `boost.json`. `package.json` is copied because `config/app.php` reads the version
   from it. `desktop\php.ini` is always copied.
3. Creates an empty `storage` skeleton, runs `composer install --no-dev --optimize-autoloader`, and pre-builds Laravel's
   package manifests (the install folder is read-only for normal users).
4. Copies the PHP runtime (without `*.pdb`, `php-cgi.exe`, `phpdbg.exe`, `php-win.exe`, `devel`, `extras`).

**Not verified yet:** only the robocopy argument list was dry-run (276 files, `public\build` present, secrets and dev
folders absent). `npm run stage`, `npm run dist` and the packaged installer were not run end to end. After
`npm run dist`, check that `dist\Hier-Sync-Local-Setup-<version>.exe` exists.

## Validate before committing
```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\validate.ps1
```
See [TESTING.md](TESTING.md). `validate.ps1` covers PHP syntax, `node --check`, `package.json`, the secrets scan, the
PHP suite and Pint. It does **not** run `npm run build`, `npm run test:unit` or `npm run test:e2e`; run those yourself
for UI changes. The manual Electron checklist is in [TESTING.md](TESTING.md#manual-electron-checklist-not-verified-yet).

## Branching and commits
Work on a feature branch (`feature/...`), keep commits focused, and add notes under `## [Unreleased]` in
`CHANGELOG.md` for anything user-visible. Never commit `.env`, `app.key`, `push-credentials.bin`, or any payroll
credentials.

## Versioning and releases
Semantic Versioning, set only in `package.json` (shown in the sidebar footer and sent in the `User-Agent`).

```
npm run release:patch   # fixes        1.0.0 -> 1.0.1
npm run release:minor   # features     1.0.0 -> 1.1.0
npm run release:major   # breaking     1.0.0 -> 2.0.0
```
Each release script bumps `package.json`, moves the Unreleased notes under the new version in `CHANGELOG.md`,
commits, and tags `vX.Y.Z`. It requires a clean git tree. **After every version bump, build the installer with
`npm run dist`** (the `/release` command does this for you). Push the commit and tag yourself.

## Build the installer
1. Have a PHP 8.4 x64 build with the required extensions under `C:\laragon\bin\php`: `scripts\stage.ps1` finds the newest
   one itself (see "Which PHP is used"; `README-DESKTOP.md` lists the extensions).
2. `npm run dist` → `dist\Hier-Sync-Local-Setup-<version>.exe` (this also runs `npm ci` and `npm run build`).
3. Each target PC still needs the SDK registered once (the installer script `build\installer.nsh` handles it).
   Updating the app keeps the user's database and saved password (they live in the user-data folder).
   New migrations run at the next launch.

## Stale parts of `README-DESKTOP.md`
`README-DESKTOP.md` was not edited. These parts no longer match the project:
- One-time setup step 2 uses `npm install --ignore-scripts=false`; use `npm ci --ignore-scripts=false` (the repo `.npmrc` turns scripts off, so the flag is needed for Electron) and add
  `npm run build`.
- "Run" omits `npm run build`; `npm start` fails without `public/build`.
- "Build installer" step 1 says to copy PHP into `php\` and step 2 to run `composer install --no-dev`; `npm run dist`
  now stages a copy itself (PHP found automatically under Laragon, or from `-PhpDir`, production composer install, `npm ci`, `npm run build`).
- It does not mention Node or the `engines` range.
- "verify with **Test** on the Devices page": Test is now in the card's **More actions** menu.
- "More documentation is in `docs/README.md`" is still right.

## Working with Claude Code
- `CLAUDE.md` links the project rules in `.claude/rules/` (architecture, payroll push contract, security, code
  style, testing).
- Slash commands in `.claude/commands/`: `/test`, `/validate`, `/release`.
- `.claude/settings.json` allows the test and validation commands and denies reading `.env`, `app.key` and
  the saved password file.
