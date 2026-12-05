<?php

namespace App\Http\Controllers;

use App\Http\Requests\SyncSettingsRequest;
use App\Models\Setting;
use App\Models\SyncLog;
use App\Services\LogPusher;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;

/** URL, username and on/off switch. The password never passes through here (Electron keeps it). */
class SyncSettingsController extends Controller
{
    public function index(LogPusher $pusher): Response
    {
        return Inertia::render('PayrollSync/Index', [
            'interval' => fn () => $pusher->intervalMinutes(),
            // Derived from settings only; same rule as the Devices page `payroll.configured`.
            'push' => fn () => [
                'enabled' => Setting::get('push_enabled', '0') === '1',
                'configured' => LogPusher::normalizeUrl((string) Setting::get('push_url', '')) !== null
                    && trim((string) Setting::get('push_username', '')) !== '',
            ],
            'last' => fn () => $this->lastPush(),
            'unsent' => fn () => $pusher->unsentCount(),
            'waitingForSerial' => fn () => $pusher->waitingForSerialCount(),
        ]);
    }

    /**
     * The last push result. Times are ISO 8601 in the app timezone.
     *
     * @return array{at: ?string, ok: ?bool, message: ?string, nextAttemptAt: ?string}
     */
    private function lastPush(): array
    {
        $tz = config('app.timezone');
        $at = Setting::get('push_last_at');
        $okSetting = Setting::get('push_last_ok');
        $message = Setting::get('push_last_message');
        $next = (int) Setting::get('push_next_attempt_at', 0);

        try {
            $atIso = $at ? Carbon::parse($at, $tz)->toIso8601String() : null;
        } catch (\Throwable) {
            $atIso = null;
        }

        return [
            'at' => $atIso,
            'ok' => $okSetting === null ? null : $okSetting === '1',
            'message' => $message === null || $message === '' ? null : (string) $message,
            'nextAttemptAt' => $okSetting === '0' && $next > time()
                ? Carbon::createFromTimestamp($next, $tz)->toIso8601String()
                : null,
        ];
    }

    public function settings(LogPusher $pusher): Response
    {
        return Inertia::render('Settings/Index', [
            // Settings only; the payroll password never reaches PHP or the page.
            'payroll' => fn () => [
                'enabled' => Setting::get('push_enabled', '0') === '1',
                'url' => (string) Setting::get('push_url', ''),
                'username' => (string) Setting::get('push_username', ''),
                'interval' => $pusher->intervalMinutes(),
                'httpAllowed' => app()->environment('local'),
            ],
            'autoSync' => fn () => [
                'enabled' => Setting::get('auto_sync_enabled', '1') === '1',
                'minutes' => max(5, min(1440, (int) Setting::get('auto_sync_minutes', 30))),
            ],
        ]);
    }

    public function save(SyncSettingsRequest $request): RedirectResponse
    {
        $data = $request->validated();

        $url = LogPusher::normalizeUrl((string) ($data['url'] ?? '')) ?? '';
        $username = trim((string) ($data['username'] ?? ''));
        $interval = (string) ($data['interval'] ?? 2);
        $enabled = ($data['enabled'] ?? false) ? '1' : '0';

        $changes = [];
        if (Setting::get('push_url', '') !== $url) {
            $changes[] = $url === '' ? 'website URL cleared' : "website URL set to {$url}";
        }
        if (Setting::get('push_username', '') !== $username) {
            $changes[] = $username === '' ? 'username cleared' : 'username changed';
        }
        if ((string) Setting::get('push_interval', 2) !== $interval) {
            $changes[] = "push interval set to {$interval} min";
        }
        if (Setting::get('push_enabled', '0') !== $enabled) {
            $changes[] = 'push '.($enabled === '1' ? 'turned on' : 'turned off');
        }
        if ($changes) {
            SyncLog::record('settings', 'info', ucfirst(implode(', ', $changes)).'.');
        }

        Setting::put('push_url', $url);
        Setting::put('push_username', $username);
        Setting::put('push_interval', $interval);
        Setting::put('push_enabled', $enabled);
        // A changed target deserves an immediate retry instead of waiting out an old backoff.
        Setting::put('push_failures', 0);
        Setting::put('push_next_attempt_at', 0);

        return back()->with('ok', 'Payroll sync settings saved.');
    }
}
