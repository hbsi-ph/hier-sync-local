const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, safeStorage } = require('electron');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');

const packaged = app.isPackaged;
const appRoot = packaged ? path.join(process.resourcesPath, 'laravel') : path.join(__dirname, '..');
// User data (database, logs, sessions) lives outside the install folder so updates never wipe it.
const dataDir = packaged ? app.getPath('userData') : path.join(appRoot, 'storage', 'desktop');

// The app was renamed ("ZK Attendance" -> "Hierpayroll AST" -> "Hier Sync Local"); carry over
// data saved under an old name, newest first.
if (packaged) {
    for (const oldName of ['Hierpayroll AST', 'ZK Attendance']) {
        const oldDir = path.join(app.getPath('appData'), oldName);
        try {
            if (fs.existsSync(oldDir) && !fs.existsSync(dataDir)) fs.renameSync(oldDir, dataDir);
        } catch (e) {
            console.log('[migrate-userdata]', e.message);
        }
    }
}

// Dev fallback: newest x64 PHP 8.x installed under Laragon, highest version first.
function laragonPhps() {
    const root = 'C:\\laragon\\bin\\php';
    const ver = (d) => (d.match(/^php-(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number);
    let dirs = [];
    try { dirs = fs.readdirSync(root); } catch { return []; }
    return dirs
        .filter((d) => /^php-8\./.test(d) && /x64/i.test(d))
        .sort((a, b) => {
            const [x, y] = [ver(a), ver(b)];
            return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]);
        })
        .map((d) => path.join(root, d, 'php.exe'));
}

function findPhp() {
    const candidates = [
        packaged ? path.join(process.resourcesPath, 'php', 'php.exe') : path.join(appRoot, 'php', 'php.exe'),
        process.env.PHP_BINARY,
        ...laragonPhps(),
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p));
}

function freePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => resolve(port));
        });
        srv.on('error', reject);
    });
}

function waitForServer(port, tries = 60) {
    return new Promise((resolve, reject) => {
        const attempt = (n) => {
            const s = net.connect(port, '127.0.0.1');
            s.on('connect', () => { s.destroy(); resolve(); });
            s.on('error', () => (n <= 0 ? reject(new Error('PHP server did not start')) : setTimeout(() => attempt(n - 1), 250)));
        };
        attempt(tries);
    });
}

let phpProc;

function phpArgs(php) {
    return [
        '-c', path.join(appRoot, 'desktop', 'php.ini'),
        '-d', `extension_dir=${path.join(path.dirname(php), 'ext')}`,
    ];
}

function laravelEnv(extra = {}) {
    fs.mkdirSync(path.join(dataDir, 'storage', 'framework', 'views'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'storage', 'framework', 'cache'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'storage', 'framework', 'sessions'), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'storage', 'logs'), { recursive: true });

    const db = path.join(dataDir, 'database.sqlite');
    if (!fs.existsSync(db)) fs.writeFileSync(db, '');

    // APP_KEY is generated once and kept in user data.
    const keyFile = path.join(dataDir, 'app.key');
    if (!fs.existsSync(keyFile)) {
        fs.writeFileSync(keyFile, 'base64:' + require('crypto').randomBytes(32).toString('base64'));
    }

    return {
        ...process.env,
        APP_VERSION: app.getVersion(),
        APP_ENV: packaged ? 'production' : 'local',
        APP_DEBUG: packaged ? 'false' : 'true',
        APP_KEY: fs.readFileSync(keyFile, 'utf8'),
        DB_CONNECTION: 'sqlite',
        DB_DATABASE: db,
        SESSION_DRIVER: 'file',
        CACHE_STORE: 'file',
        QUEUE_CONNECTION: 'sync',
        LARAVEL_STORAGE_PATH: path.join(dataDir, 'storage'),
        APP_TIMEZONE: 'Asia/Manila',
        SESSION_LIFETIME: '10080',
        INERTIA_SSR_ENABLED: 'false', // client-side rendering only; never call an SSR server
        ...extra,
    };
}

async function startLaravel() {
    const php = findPhp();
    if (!php) throw new Error('php.exe not found. Place a PHP 8.2+ x64 build in the "php" folder.');

    const env = laravelEnv();
    const opts = { cwd: appRoot, env, windowsHide: true };

    const mig = spawnSync(php, [...phpArgs(php), 'artisan', 'migrate', '--force'], opts);
    if (mig.status !== 0) throw new Error('Database migration failed:\n' + mig.stderr?.toString() + mig.stdout?.toString());

    const port = await freePort();
    phpProc = spawn(php, [...phpArgs(php), '-S', `127.0.0.1:${port}`, '-t', path.join(appRoot, 'public'), path.join(appRoot, 'vendor', 'laravel', 'framework', 'src', 'Illuminate', 'Foundation', 'resources', 'server.php')],
        // Laravel's router script resolves index.php from the working directory, so serve from public/.
        { ...opts, cwd: path.join(appRoot, 'public') });
    phpProc.stderr.on('data', (d) => console.log('[php]', d.toString().trim()));
    await waitForServer(port);
    return port;
}

// Auto sync: a separate PHP process runs once a minute so a slow device never blocks the UI
// server. The command itself decides which devices are due (see devices:auto-sync).
let autoSyncTimer;
let autoSyncRunning = false;

function startAutoSync(php) {
    const tick = () => {
        if (autoSyncRunning) return;
        autoSyncRunning = true;
        const p = spawn(php, [...phpArgs(php), 'artisan', 'devices:auto-sync'], { cwd: appRoot, env: laravelEnv(), windowsHide: true });
        p.stdout.on('data', (d) => console.log('[auto-sync]', d.toString().trim()));
        p.stderr.on('data', (d) => console.log('[auto-sync:err]', d.toString().trim()));
        p.on('close', () => { autoSyncRunning = false; });
    };
    setTimeout(tick, 10000);
    autoSyncTimer = setInterval(tick, 60000);
}

// ---- Push to Hier Payroll -------------------------------------------------------------------
// The password is encrypted with Electron safeStorage (Windows DPAPI) and kept in user data.
// PHP cannot decrypt it, so only the spawned artisan process gets it, through its environment.
const pwFile = () => path.join(dataDir, 'push-credentials.bin');

function readPassword() {
    try {
        if (!fs.existsSync(pwFile()) || !safeStorage.isEncryptionAvailable()) return '';
        return safeStorage.decryptString(fs.readFileSync(pwFile()));
    } catch (e) {
        console.log('[push] could not read saved password');
        return '';
    }
}

let pushTimer;
let pushRunning = false;
let appOrigin = '';

// Runs `artisan logs:push ...` and resolves with its parsed JSON line. Never rejects.
function runPush(args) {
    return new Promise((resolve) => {
        const php = findPhp();
        if (!php) return resolve({ ok: false, message: 'php.exe not found.' });
        const env = laravelEnv({ HIER_PUSH_PASSWORD: readPassword() });
        const p = spawn(php, [...phpArgs(php), 'artisan', 'logs:push', '--json', ...args], { cwd: appRoot, env, windowsHide: true });
        let out = '';
        p.stdout.on('data', (d) => { out += d.toString(); });
        p.stderr.on('data', (d) => console.log('[push:err]', d.toString().trim()));
        p.on('error', (e) => resolve({ ok: false, message: e.message }));
        p.on('close', () => {
            const line = out.trim().split(/\r?\n/).filter(Boolean).pop() || '';
            try { resolve(JSON.parse(line)); } catch { resolve({ ok: false, message: 'Unexpected response from the push command.' }); }
        });
    });
}

// Every 2 minutes, no overlapping runs (the command also holds a Cache::lock).
function startPush() {
    const tick = async () => {
        if (pushRunning) return;
        pushRunning = true;
        try {
            const r = await runPush(['--scheduled']);
            if (!r.idle) console.log('[push]', r.message);
        } finally {
            pushRunning = false;
        }
    };
    setTimeout(tick, 15000);
    pushTimer = setInterval(tick, 60000); // the command itself enforces the configured interval
}

// Only the app's own page (loopback origin of this session) may talk to the main process.
function trusted(event) {
    const url = event.senderFrame && event.senderFrame.url;
    return Boolean(appOrigin) && typeof url === 'string' && (url === appOrigin || url.startsWith(appOrigin + '/'));
}

function registerPushIpc() {
    ipcMain.handle('sync:has-password', (e) => trusted(e) && fs.existsSync(pwFile()));

    ipcMain.handle('sync:set-password', (e, password) => {
        if (!trusted(e)) return { ok: false, message: 'Not allowed.' };
        if (typeof password !== 'string' || password.length === 0 || password.length > 512) return { ok: false, message: 'Invalid password.' };
        if (!safeStorage.isEncryptionAvailable()) return { ok: false, message: 'Secure storage is not available on this PC, so the password was not saved.' };
        fs.writeFileSync(pwFile(), safeStorage.encryptString(password));
        return { ok: true, message: 'Password saved securely.' };
    });

    ipcMain.handle('sync:clear-password', (e) => {
        if (!trusted(e)) return { ok: false };
        try { fs.rmSync(pwFile(), { force: true }); } catch { /* nothing to remove */ }
        return { ok: true };
    });

    ipcMain.handle('sync:test', (e) => (trusted(e) ? runPush(['--test']) : { ok: false, message: 'Not allowed.' }));

    ipcMain.handle('sync:push-now', async (e) => {
        if (!trusted(e)) return { ok: false, message: 'Not allowed.' };
        if (pushRunning) return { ok: false, message: 'A push is already running. Try again in a moment.' };
        pushRunning = true;
        try { return await runPush(['--force']); } finally { pushRunning = false; }
    });

    ipcMain.handle('sync:push-range', async (e, from, to) => {
        if (!trusted(e)) return { ok: false, message: 'Not allowed.' };
        const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
        if (!isDate(from) && !isDate(to)) return { ok: false, message: 'Pick a start or end date.' };
        if ((from && !isDate(from)) || (to && !isDate(to))) return { ok: false, message: 'Invalid date.' };
        if (pushRunning) return { ok: false, message: 'A push is already running. Try again in a moment.' };
        pushRunning = true;
        try {
            const args = ['--force'];
            if (from) args.push(`--from=${from}`);
            if (to) args.push(`--to=${to}`);
            return await runPush(args);
        } finally { pushRunning = false; }
    });
}

const ICON_PATH = path.join(__dirname, 'icon.png');
// The very first launch on a machine always shows the window, even if started with --hidden (a leftover login item).
const firstRunMarker = path.join(app.getPath('userData'), 'first-run-done');
const isFirstRun = !fs.existsSync(firstRunMarker);
if (isFirstRun) {
    try { fs.mkdirSync(path.dirname(firstRunMarker), { recursive: true }); fs.writeFileSync(firstRunMarker, new Date().toISOString()); } catch { /* best effort */ }
}
const startHidden = process.argv.includes('--hidden') && !isFirstRun;
let win;
let tray;
let quitting = false;
let notifiedTray = false;

/** A bundled brand logo (copied under electron/ because only electron/** ships) as a data URI, or '' if unreadable. */
function splashLogo(file) {
    try {
        return 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname, file)).toString('base64');
    } catch {
        return '';
    }
}

/**
 * The page shown while the database migrates and PHP starts. A self-contained data: page (no network, no fonts to
 * load), using the app's colours: navy in dark mode, Mist in light mode. The slow-start note appears by CSS alone
 * after 8 s, and the spinner stops under prefers-reduced-motion.
 */
function buildSplash() {
    const dark = splashLogo('splash-logo-dark.svg');
    const light = splashLogo('splash-logo-light.svg');
    const version = app.getVersion();
    return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Hier Sync Local</title>
<meta name="color-scheme" content="light dark">
<style>
  :root{color-scheme:light dark;--bg:#F5F6F8;--text:#212735;--muted:#566074;--ring-track:rgba(33,39,53,.15);--ring:#212735}
  @media (prefers-color-scheme:dark){:root{--bg:#151A24;--text:#F1F4F9;--muted:#A3ADC2;--ring-track:rgba(241,244,249,.18);--ring:#15DD58}}
  html,body{height:100%;margin:0}
  body{display:grid;place-items:center;background:var(--bg);color:var(--text);font:500 15px/1.5 "Montserrat","Segoe UI",system-ui,sans-serif}
  main{display:grid;justify-items:center;gap:20px;padding:24px;text-align:center}
  .logo{width:min(220px,50vw);height:auto;display:block}
  .logo.on-dark{display:none}
  @media (prefers-color-scheme:dark){.logo.on-light{display:none}.logo.on-dark{display:block}}
  .ring{width:36px;height:36px;box-sizing:border-box;border:4px solid var(--ring-track);border-top-color:var(--ring);border-radius:50%;animation:spin .9s linear infinite}
  .status{margin:0;font-weight:600}
  .slow,.version{margin:0;color:var(--muted);font-size:13px}
  .slow{opacity:0;animation:show .4s ease-out 8s forwards}
  @keyframes spin{to{transform:rotate(360deg)}}
  @keyframes show{to{opacity:1}}
  @media (prefers-reduced-motion:reduce){.ring{animation:none;border-top-color:var(--ring-track);border-right-color:var(--ring)}.slow{animation-duration:1ms}}
</style>
<main role="status" aria-live="polite">
  ${light ? `<img class="logo on-light" src="${light}" alt="Hier Sync">` : ''}${dark ? `<img class="logo on-dark" src="${dark}" alt="Hier Sync">` : ''}
  <div class="ring" aria-hidden="true"></div>
  <p class="status">Starting up…</p>
  <p class="slow">Still starting. The first launch after an update can take a little longer.</p>
  <p class="version">Version ${version}</p>
</main></html>`;
}

async function createWindow() {
    win = new BrowserWindow({
        width: 1200, height: 800, minWidth: 720, minHeight: 560, title: 'Hier Sync Local', icon: ICON_PATH,
        autoHideMenuBar: true, backgroundColor: '#212735', show: false,
        maximizable: false, fullscreenable: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    // The window may only show our own local page; anything else opens nowhere.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith('data:') && !(appOrigin && (url === appOrigin || url.startsWith(appOrigin + '/')))) e.preventDefault();
    });
    // Electron ignores the constructor option on some Windows setups, so enforce it explicitly.
    win.setMaximizable(false);
    win.on('maximize', () => win.unmaximize());
    // Show a splash right away: migrating the database and starting PHP takes several seconds.
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildSplash()));
    win.once('ready-to-show', () => {
        if (startHidden) return;
        win.show();
        // Launched from the installer's finish page, Windows may keep focus on the installer and leave the window behind
        // it, so the app looks like it is only in the tray. A brief always-on-top pulse brings it to the front.
        win.setAlwaysOnTop(true);
        win.focus();
        setTimeout(() => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); }, 500);
    });

    // Windows/Electron can leave the page without keyboard focus (inputs show but won't accept typing),
    // e.g. after the splash is swapped for the app or after a native confirm() dialog. Re-focus the page.
    const focusPage = () => { if (win && !win.isDestroyed() && win.isFocused()) win.webContents.focus(); };
    win.on('focus', focusPage);
    win.webContents.on('did-finish-load', focusPage);
    win.webContents.on('dom-ready', focusPage);

    // Closing the window keeps the app (and auto sync) running in the system tray.
    win.on('close', (e) => {
        if (quitting) return;
        e.preventDefault();
        win.hide();
        if (!notifiedTray && Notification.isSupported()) {
            notifiedTray = true;
            new Notification({ title: 'Hier Sync Local is still running', body: 'Auto sync continues in the background. Use the tray icon to open or quit.' }).show();
        }
    });

    try {
        const port = await startLaravel();
        appOrigin = `http://127.0.0.1:${port}`;
        registerPushIpc();
        await win.loadURL(`${appOrigin}/`);
        startAutoSync(findPhp());
        startPush();
    } catch (e) {
        dialog.showErrorBox('Hier Sync Local failed to start', String(e.message || e));
        quitting = true;
        app.quit();
    }
}

function showWindow() {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
}

function runSyncNow() {
    const php = findPhp();
    if (!php) return;
    const p = spawn(php, [...phpArgs(php), 'artisan', 'devices:auto-sync', '--force'], { cwd: appRoot, env: laravelEnv(), windowsHide: true });
    p.on('close', () => {
        if (Notification.isSupported()) new Notification({ title: 'Hier Sync Local', body: 'Sync finished. Open the app to see the results.' }).show();
        if (win && win.isVisible()) win.webContents.reload();
    });
}

function createTray() {
    // tray.png (16 px) and tray@2x.png (32 px) are the simplified favicon art; Electron picks the @2x file on HiDPI.
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
    tray.setToolTip('Hier Sync Local');
    const menu = () => Menu.buildFromTemplate([
        { label: 'Open Hier Sync Local', click: showWindow },
        { label: 'Sync all devices now', click: runSyncNow },
        { type: 'separator' },
        {
            label: 'Start with Windows',
            type: 'checkbox',
            enabled: packaged,
            checked: app.getLoginItemSettings().openAtLogin,
            click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }),
        },
        { type: 'separator' },
        { label: 'Quit', click: () => { quitting = true; app.quit(); } },
    ]);
    tray.on('click', showWindow);
    tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

// Windows names toast notifications after the app's user model id. The installed app uses the appId from package.json
// (the same id the installer puts on its shortcut, so the toast shows "Hier Sync Local" and its icon). Without this the
// header reads "electron.app.Electron". In development there is no installed shortcut, so use the plain product name.
app.setAppUserModelId(app.isPackaged ? 'com.hierpayroll.hiersynclocal' : 'Hier Sync Local');

if (!app.requestSingleInstanceLock()) {
    // Another copy is already running (possibly hidden in the tray): it will show its window.
    quitting = true;
    app.quit();
} else {
    app.on('second-instance', showWindow);
    app.whenReady().then(() => { createTray(); createWindow(); });
}

// Stay alive in the tray when every window is closed.
app.on('window-all-closed', () => {});
app.on('before-quit', () => { quitting = true; });
app.on('quit', () => { clearInterval(autoSyncTimer); clearInterval(pushTimer); if (phpProc) phpProc.kill(); });
