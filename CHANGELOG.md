# Changelog

All notable changes to Hier Sync Local, from the first commit to today. Versions follow
[Semantic Versioning](https://semver.org): `major.minor.patch`. The version lives in `package.json` and is shown at
the bottom of the sidebar.

To release: add notes under **Unreleased**, commit, then run one of

```
npm run release:patch   # bug fixes          1.0.0 -> 1.0.1
npm run release:minor   # new features       1.0.0 -> 1.1.0
npm run release:major   # breaking changes   1.0.0 -> 2.0.0
```

That bumps `package.json`, moves the Unreleased notes under the new version, commits and tags `vX.Y.Z`.
Then `npm run dist` builds the installer with the same version in its name.

## [Unreleased]

### Fixed
- The first launch on a machine always shows the window instead of starting hidden in the tray.
- Payroll push and **Test connection** no longer fail with "cURL error 60" (unable to get local issuer certificate):
  server certificates are now checked against the Windows certificate store.

## [1.4.0] - 2026-12-05

### Added
- **New Devices page** (first part of the interface redesign; the other pages follow below). The Devices page is now built with Vue 3, Inertia and Tailwind 4: a navy sidebar with the six
  menu items, a thin summary strip, one card per device, dialogs to add, edit and remove a device, and messages that
  appear as toasts. Details: [docs/USER-GUIDE.md](docs/USER-GUIDE.md).
- **Two statuses per device.** *Device link* (terminal to this app) is the live Connected / Unreachable check with a
  **Recheck** button. *Payroll link* (this app to Hier Payroll) is read from the last recorded push: `Sent N records`,
  `Failed`, `Not registered in Hier Payroll`, `Push off`, `Not configured` or `No push yet`. It is not a live test.
- **Not registered in Hier Payroll.** When Hier Payroll answers `404 Unknown device.` for a device serial, the card says so
  and tells you to register the serial in Hier Payroll. The reason is stored in the new nullable `sync_logs.reason`
  column (migration `2026_12_05_000001_add_reason_to_sync_logs_table`, runs at the next launch; old rows stay empty and
  count as plain failures).
- **Device actions run in the background.** Pull logs, Pull users, Test and Set device time no longer block the page:
  the app starts a background process and the card shows progress and the result. A device runs one action at a time,
  and removing a busy device is refused with a message. A running action is picked up again after a page reload, and
  auto sync runs show as busy too.
- **Merged problem message** on each card (failed sync, failed or unregistered payroll push, "Auto sync failed N times
  in a row") with a **Show details** button when the text is long or there are several problems, and one page-level line when payroll push is off or not set up.
- The Devices page shows a read-only line such as "Auto sync: every 30 min" with a link to Settings, where the interval
  is set.
- The Devices page refreshes its data when the window regains focus (at most once every 10 seconds).
- New internal endpoints: `POST /devices/{device}/actions` and `GET /devices/{device}/actions/{id}`. See
  [docs/INTERNAL-API.md](docs/INTERNAL-API.md).
- New build requirements: Node `^20.19.0 || >=22.12.0` (`engines` in `package.json`) and `npm run build` before
  `npm start`, because the pages are served from `public/build`. `npm run stage` now runs `npm ci` and `npm run build`.
  New scripts: `build`, `dev:ui`, `test:unit` (Vitest) and `test:e2e` (Playwright with Microsoft Edge; needs Node with
  `node:sqlite` and PHP 8.4 on PATH). New composer package `inertiajs/inertia-laravel`; new dev packages Vite, Vue,
  Inertia, Tailwind, Vitest, Playwright and axe-core.
- New environment variables passed by the desktop shell: `APP_TIMEZONE`, `SESSION_LIFETIME` (10080 minutes) and
  `INERTIA_SSR_ENABLED=false`. The minimum window size is 720 x 560.
- New runtime icons for the window and the tray (`electron/icon.png`, `tray.png`, `tray@2x.png`) and a favicon.
- **New Attendance page** (fifth and last part of the interface redesign), built with Vue 3 and Inertia like the other pages.
  Filters (**Device**, exact **Enroll no.**, **From**, **To**) with **Filter** and **Reset**, a table (Employee, Date and time,
  Type, Verified by, Device) with **Newer** and **Older** paging, 50 records per page, and **Export CSV**. Details:
  [docs/USER-GUIDE.md](docs/USER-GUIDE.md#attendance), [docs/INTERNAL-API.md](docs/INTERNAL-API.md#attendance).
- **Attendance filters are validated.** Messages appear under the field ("Enter a valid date, for example 2026-12-05.",
  "Enter a complete date.", "The end date can't be before the start date.", "Enter up to 24 characters.", "Choose a device from the
  list."); the valid filters are kept (error bag `filters`). The Enroll no. filter stays an exact match, and `0` is a real number.
- **Attendance CSV starts with a UTF-8 byte-order mark**, so Excel shows names in any alphabet correctly. The file follows the
  applied filters and uses the same order as the page.
- **Index on `attendance_logs.punched_at`** (new migration). Paging and the export no longer scan the whole table. The first
  launch after the update builds it, about 1 to 2 seconds on a year of data.
- Names on the Attendance page are looked up by device and enroll number in the same query, without loading every user.
- **New Settings page** (second part of the interface redesign), built with Vue 3 and Inertia like Devices. It has two
  independent cards, each with its own Save button: **Payroll push** (switch, website URL, auto push interval, username,
  password, **Save settings**, **Test connection**, **Remove password**) and **Device auto-sync** (switch, interval in
  minutes, **Save auto-sync settings**). Details: [docs/USER-GUIDE.md](docs/USER-GUIDE.md#settings).
- **Test connection warns about unsaved changes.** It always tests the saved settings. If you changed the switch, URL,
  interval or username, or typed a password, the page says "You have unsaved changes. Testing the saved settings." (with
  a second line when a password was typed: it is not used until you save).
- **Password hints.** A "Password saved" or "No password" label next to the field, and, when push is on and no password
  is saved, "No password is saved, so pushes will be skipped." Saving is not blocked. **Remove password** appears only
  when a password is saved. The password still goes only to the desktop app, which keeps it encrypted on this PC; it is
  never in the database, the logs, the page data or a request to the server.
- When the page is opened outside the desktop app it says "Open this page in the Hier Sync Local desktop app to set the
  password and test the connection."
- Validation errors of the two cards are kept apart (Inertia error bags `payroll` and `autoSync`), so an error on one
  card never shows on the other. See [docs/INTERNAL-API.md](docs/INTERNAL-API.md#settings).
- **New Payroll Sync and Sync logs pages** (third part of the interface redesign), built with Vue 3 and Inertia like
  Devices and Settings. At that point Users and Attendance still had the old look. Payroll Sync has a three-part strip (Last
  push, Unsent records, Last result), notes (push not set up, last result with the next retry, records waiting for a
  serial number) and the **Push by date range** card. Sync logs has a strip, filters (device, type, level, from, to
  with **Filter** and **Reset**), a table that scrolls inside its card, and paging. Details:
  [docs/USER-GUIDE.md](docs/USER-GUIDE.md#payroll-sync).
- **Sync logs filters are checked.** A bad date (for example 2026-02-30), a reversed range, an unknown or removed
  device, type or level now shows a friendly message under the field and keeps the other filters, instead of an error
  page. A page number that is too high or not a number goes to the nearest real page. The same applies to
  Export CSV. See [docs/INTERNAL-API.md](docs/INTERNAL-API.md#payroll-sync-and-sync-logs).
- **Push range form checks** the dates before sending and shows inline errors ("Pick a start or end date.", "The start
  date is after the end date.", "Enter a complete date."), a "Sending..." busy state, and refreshes the numbers without
  reloading the page.
- **New Users page** (fourth part of the interface redesign), built with Vue 3 and Inertia. Only Attendance still has the
  old look. Filter by **Device** and **Search** (name, display name, enroll number or card number) with **Filter** and
  **Reset**; the list shows the name, card, device and an **Enabled** or **Disabled** pill (word and icon), 50 per page, with
  a "Device stores: NAME" line when the terminal keeps a shorter name. **Edit** opens a dialog for the name, the card number
  (digits only, up to 10; leave it blank or enter 0 to clear the card) and the **Enabled** switch. **Save to device**
  writes it to the terminal and waits, showing "Saving to device…" and, after about 8 seconds, "Still waiting for the
  device…". Details: [docs/USER-GUIDE.md](docs/USER-GUIDE.md#users).
- **Users filters are checked.** An unknown or removed device or a search over 100 characters shows a friendly message
  under the field and keeps the other filters, instead of an error page; a page number that is too high or not a number
  goes to the nearest real page. See [docs/INTERNAL-API.md](docs/INTERNAL-API.md#users).
- **Duplicate card is caught before the device is called.** Cards are compared as numbers on the same device (`007` and `7`
  are the same card) and the message "Card N is already assigned to another user on this device." shows under **Card
  number**. Nothing is written to the terminal.
- **Partial save message.** If the terminal was updated but this app could not save its own copy, the page says "Saved to
  the device, but this app could not update its copy. Pull users to refresh."

### Changed
- **Timezone is now Asia/Manila** (`APP_TIMEZONE`, default `Asia/Manila`; `desktop/php.ini` says the same). Timestamps
  that the app wrote in UTC before this change (sync log times, `sent_at`, `push_last_at`, last sync times) read 8 hours
  earlier than the real time until they are replaced by new ones. This is accepted and there is no migration.
- Device fields are validated with friendlier messages and field names ("IP address or hostname", "Machine number"). An
  IP made only of digits and dots must be a valid IPv4 address; hostnames are allowed; IPv6 is rejected.
- **Pull users, Test, Set device time, Edit and Remove device** moved into the card's **More actions** menu. **Pull logs**
  stays on the card as a button. **Add device** is the main button at the top of the page.
- `POST /auto-sync` now validates both fields (`enabled` is required). The interval limits are unchanged (5 to 1440
  minutes).
- The build script `scripts/stage.ps1` finds PHP 8.4+ automatically (the newest `php-8.4+` folder under
  `C:\laragon\bin\php`, the same search as `validate.ps1`); `-PhpDir` is an optional override. `npm run stage` and
  `npm run dist` no longer need the PHP 8.4.26 folder.
- `devices:auto-sync` now takes the same per-device lock as manual actions and skips a device that is busy.
- **Windows notifications are named "Hier Sync Local".** The app now sets its Windows app id (the installer's `appId` when
  installed, the plain product name when run with `npm start`), so the "still running" and "sync finished" notifications no
  longer say "electron.app.Electron".
- **The start-up screen has the new design.** While the database migrates and PHP starts, the window shows the Hier Sync
  stacked logo, a spinner, "Starting up…" and the version, in light or dark mode like the rest of the app. After 8 seconds it
  adds "Still starting. The first launch after an update can take a little longer.", and the spinner stops when the system asks
  for reduced motion. The two logo files are copied under `electron/` (`splash-logo-dark.svg`, `splash-logo-light.svg`).
- **Attendance Type labels are sentence case:** Check in, Check out, Break out, Break in, Overtime in, Overtime out (they were
  "Check-In", "Check-Out", "Break-Out", "Break-In", "OT-In" and "OT-Out"). The CSV Type column uses the same words. An unknown type now reads "Mode N" (for example "Mode 7").
  Times are shown as "5 Dec 2026" and "14:03:09" (24-hour, as on the other pages).
- **Sync logs CSV uses the stronger shared escaping** (`App\Support\CsvSafe`, also used by Attendance): a text cell is also
  prefixed with `'` when only spaces, a tab or a line break come before the `=`, `+`, `-` or `@`. Its header and no-BOM format
  are unchanged.
- Attendance is now an in-app link in the menu (no full page load between any pages).
- **URL and username are required only when push is on.** With push off you can clear them (and save). A URL that is not
  empty must still be a valid https:// address, also with push off. A blank interval is saved as 2 minutes.
  `POST /payroll-sync` no longer needs `enabled`: absent means off.
- Friendlier validation messages: "Enter the website address.", "Enter the username.", "Enter a whole number from 1 to
  60." (push interval) and "Enter a whole number from 5 to 1440." (auto-sync interval).
- The message after saving the auto-sync card is now "Device auto-sync settings saved."
- Settings is now an in-app link in the menu (no full page load from Devices).
- **Export CSV** follows the filters you applied (not only the page you see) and neutralises cells that look like
  spreadsheet formulas: text starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`.
- **Sync logs times** show the day, month, year and time ("5 Dec 2026, 14:03:09") and the Asia/Manila zone is named in
  the column header.
- The Payroll Sync and Sync logs menu items are in-app links (no full page load between the four new pages).
- **Users search matches text literally.** `%` and `_` used to act as wildcards; they now match themselves, and a search of
  `0` is applied like any other text. Letter case is ignored for A to Z only.
- **An empty `enabled` value leaves the user alone.** A blank `enabled` used to disable the user; now absent, null and blank
  all keep the terminal's state. Only a real true or false changes it (the page always sends one).
- **Card number 0 clears the card**, the same as leaving it blank (the terminal uses 0 for no card).
- Users uses an in-app link in the menu (no full page load from the other new pages).
- The Users list order now ends with the record id, so paging is stable.

### Fixed
- **Attendance no longer fails with an error page on an invalid date** (such as `2026-02-30`) or other bad filter values in the
  address: it shows a message under the field and keeps the valid filters.
- **Attendance CSV formula injection.** Cells that start with `=`, `+`, `-`, `@`, a tab or a carriage return (or have spaces before
  one of those) are saved with a leading `'`, so Excel does not run them as formulas.

### Removed
- The routes `devices.sync-logs`, `devices.sync-users`, `devices.test` and `devices.sync-time` (and their controller
  methods). Use `POST /devices/{device}/actions` instead.
- The Devices Blade view and `welcome.blade.php`.
- The Blade view `resources/views/attendance/index.blade.php`, the Blade layout `resources/views/layout.blade.php` and
  `resources/views/components/icon.blade.php`. No Blade page remains; only `app.blade.php` (the Inertia root view) is left.
- The old Blade Settings page (`resources/views/settings/index.blade.php`). The route `settings.index` stays and now
  renders the Vue page.
- The **rejected records** banner, list and **Retry rejected** button on Payroll Sync, the route `sync.retry-rejected`,
  and `LogPusher::retryRejected()` and `rejectedCount()`. The push code never recorded rejected rows (Hier Payroll
  returns no per-record results), so they never showed anything. Push behaviour is unchanged.
- The Blade views `resources/views/sync/index.blade.php` and `resources/views/sync-logs/index.blade.php`.
- The Blade view `resources/views/users/index.blade.php`. The route names stay.

### Not verified yet
- A real Electron run (`npm start`), `npm run stage`, `npm run dist`, `npm run dev:ui` and the packaged installer; real ZKTeco terminals;
  NVDA or Narrator; a real Windows High Contrast theme; a real `419` in a session; background actions when Electron quits. The manual checklist is in
  [docs/TESTING.md](docs/TESTING.md).

## [1.3.0] - 2026-11-26

### Added
- Enable or disable a user from the Users page: the Edit dialog has an Enabled switch that writes the state to the
  device. A disabled user can't punch. Rebuild `bridge/zkbridge.exe` to get the device side.
- Full employee names on terminals that store short ones: when the device keeps fewer characters than you typed (older
  models keep 8), the full name is kept in this app and shown on Users and Attendance. Pulling users no longer undoes
  it unless the name is changed on the terminal itself.

### Fixed
- Saving a user now reads the name back from the device instead of assuming it was stored.

## [1.2.0] - 2026-11-26

### Fixed
- Device names in the console code page (not UTF-8) no longer break the pull; the bridge output is now read as UTF-8 and older builds fall back to Windows-1252.
- Verify modes 3 to 8 (password, card and combined modes) now show readable labels instead of raw numbers.

### Changed
- Auto sync no longer writes a history row for every repeated "device unreachable" failure; only the first failure and the recovery are logged.
- Unreachable devices are retried after 5, 10, 20, then 30 minutes instead of every sync interval. Manual and forced pulls always try and always log.

## [1.1.1] - 2026-11-26

### Fixed
- The installer and app executable now carry the Hier Sync icon. electron-builder skipped icon editing because
  `signAndEditExecutable` is off, so an `afterPack` hook (`build/after-pack.js`) applies `build/icon.ico` with the new
  `rcedit` dev dependency.

## [1.1.0] - 2026-11-25

Everything since 1.0.0: Settings and Sync logs pages, per-device push to the new Hier Payroll API, date range push,
versioning and project tooling.

### Added
- **Settings page** (sidebar): Hier Payroll connection (switch, website URL, username, password, auto-push interval,
  Test connection) and device auto-sync, as stacked full-width cards. One **Save settings** button saves the password
  (kept by Electron) and the rest together.
- **Sync logs page** (sidebar): history of pushes per device (success or error with reason, record count, duration),
  device syncs, user pulls, connection tests, settings changes and skipped runs. Filters (device, type, level, dates),
  pagination, CSV export, a rejected-records list with **Retry rejected**, 24-hour stats, and automatic deletion of
  entries older than 30 days. Devices page shows each device's last push result.
- **Push by date range** on Payroll Sync: resends every log between From and To, including ones already sent.
- **Configurable auto-push interval** (1–60 minutes, default 2). The shell ticks every minute and the command
  enforces the interval.
- **Auto push now sends today's logs** (resent each interval) **plus any unsent older logs**.
- New Hier Payroll Sync logo, favicon, apple-touch icon, window/installer icon and tray icon.
- **Versioning:** version shown in the sidebar and sent as `User-Agent: HierSyncLocal/<version>`; `npm run
  release:patch|minor|major` scripts; this changelog.
- **Project tooling:** `.claude/` folder (rules, `/test`, `/validate`, `/release` commands, permissions),
  `docs/` (architecture, push API, testing, development), `scripts/validate.ps1` (PHP/JS syntax, package.json,
  secrets scan, tests, style), and a project guide in `CLAUDE.md` linking them.
- Responsive sidebar and layout for narrow windows; global `[hidden]` rule.

### Changed
- **Push contract:** logs go to `POST /api/sync-local/v1/logs`, one request per device, as
  `{ deviceSerial, logs: [{ enrollNumber, punchedAt, inOutMode, verifyMode, workCode }] }`. A batch counts as accepted on
  a 2xx response unless `success` is `false`. A failing device no longer blocks the others and its error is named in the
  result.
- **Test connection** now calls `GET /api/sync-local/v1/devices` (read-only) instead of posting an empty batch.
- Payroll Sync page simplified to stats, alerts and Push by date range; connection settings moved to Settings. The
  **Push now** button was removed (auto push and range push remain).
- Device auto-sync interval minimum lowered from 30 to **5 minutes** (and its setting moved to Settings).
- Faster local server: opcache enabled in `desktop/php.ini`, SQLite WAL mode, device status probe timeout 2 s → 1 s.
- Manual **Pull logs** now records its result on the device and in Sync logs.
- The device serial number is fetched automatically during the first log sync, so pushes no longer wait for someone to
  press **Test**.
- `ExampleTest` now checks the real behaviour (home redirects to Devices); `phpunit.xml` sets a test `APP_KEY`.

### Fixed
- Attendance page and CSV export showed the wrong name when two devices used the same enroll number (names are now
  keyed by device and enroll number).
- Settings page showed hidden elements (password field) outside the desktop app.

## [1.0.0] - 2026-11-18

First release line: the desktop app (Laravel 13 + Electron) that reads ZKTeco terminals and pushes attendance to
Hier Payroll.

### 2026-11-18: Push to Hier Payroll
- Sender that posts unsent attendance logs over HTTPS with HTTP Basic Auth, every 2 minutes
  (`logs:push` command with `--test`, `--force`, `--batch`, `--json`; lock prevents overlapping runs).
- Migration adding `sent_at` (indexed) and `push_error` to `attendance_logs`.
- Oldest first, 500 logs per request; rows marked sent only when the server confirms them; server-rejected rows are
  parked so they don't block the queue, with **Retry rejected**.
- Failures keep logs queued in order and retry with backoff (2, 4, 8… up to 30 minutes).
- Stable per-install `installation_id`; each log carries its device serial.
- HTTPS only (plain HTTP only when `APP_ENV=local`), credentials-in-URL refused, redirects not followed.
- **Payroll Sync** page: URL, username, on/off, last push, result, unsent count, Test connection, Push now.
- Electron: password encrypted with `safeStorage` and handed to `artisan` only through `HIER_PUSH_PASSWORD`;
  `contextBridge` preload with origin-checked IPC, `nodeIntegration` off, sandbox on, navigation locked to the local
  origin; push timer with no overlap.
- Feature tests for the push flow and settings page.

### 2026-11-17: Rename and SDK setup
- Renamed "Hierpayroll AST" to **Hier Sync Local** (UI, package name, installer name, app ID); user data saved under
  the old name is carried over on first launch.
- **Register SDK** button on the "SDK not ready" banner (runs `sdk\register-sdk.ps1` elevated through a UAC prompt).
- PHP lookup picks the newest x64 PHP 8.x under Laragon instead of a hard-coded list (which fell back to PHP 8.1 and
  failed the migration).

### 2026-11-16: Users page and card numbers
- **Users** page listing users pulled from devices, with search and device filter.
- Edit a user's card number (and name) and write it back to the device.
- `card_number` column on `device_users`; the `zkbridge.exe` .NET bridge gained user editing.

### 2026-10-23 to 2026-10-26: Initial app
- Laravel 13 app wrapped in Electron (`electron/main.js`): starts a local PHP server on a free port, migrates the
  database, stores data in the user-data folder (or `storage\desktop` in development).
- **Devices** page: add/edit/remove ZKTeco terminals by IP, port and machine number; live "connected" check;
  **Test** (reads serial and time), **Pull logs**, **Pull users**, **Set device time**.
- Device access through `bridge\zkbridge.exe`, a .NET wrapper around the ZKTeco Standalone SDK (`zkemkeeper.dll`),
  because PHP COM can't pass the SDK's by-reference outputs. SDK files and registration scripts included.
- **Attendance** page with filters (device, enroll number, dates) and CSV export; duplicate punches are ignored.
- **Auto sync**: a background `devices:auto-sync` command (every minute tick, per-device interval) pulls new logs
  while the app is open, recording the last result per device.
- SQLite database with `devices`, `attendance_logs`, `device_users` and `settings` tables.
- NSIS installer (`npm run dist`) that registers the ZKTeco SDK during install; Montserrat font and the HBSI brand
  colours.
