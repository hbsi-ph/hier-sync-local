<?php

namespace App\Http\Controllers;

use App\Http\Requests\SyncSettingsRequest;
use App\Models\Setting;
use App\Models\SyncLog;
use App\Services\LogPusher;
use Illuminate\Http\RedirectResponse;
use Illuminate\View\View;
use Inertia\Inertia;
use Inertia\Response;

/** URL, username and on/off switch. The password never passes through here (Electron keeps it). */
class SyncSettingsController extends Controller
{
    public function index(LogPusher $pusher): View
    {
        return view('sync.index', [
            'enabled' => Setting::get('push_enabled', '0') === '1',
            'url' => Setting::get('push_url', ''),
            'username' => Setting::get('push_username', ''),
            'interval' => $pusher->intervalMinutes(),
            'lastAt' => Setting::get('push_last_at'),
            'lastOk' => Setting::get('push_last_ok'),
            'lastMessage' => Setting::get('push_last_message'),
            'nextAttempt' => (int) Setting::get('push_next_attempt_at', 0),
            'unsent' => $pusher->unsentCount(),
            'rejected' => $pusher->rejectedCount(),
            'noSerial' => $pusher->waitingForSerialCount(),
            'httpAllowed' => app()->environment('local'),
            'configured' => Setting::get('push_enabled', '0') === '1' && Setting::get('push_url', '') !== '' && Setting::get('push_username', '') !== '',
        ]);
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

    public function retryRejected(LogPusher $pusher): RedirectResponse
    {
        $count = $pusher->retryRejected();

        return back()->with('ok', "{$count} rejected record(s) queued to send again.");
    }
}
