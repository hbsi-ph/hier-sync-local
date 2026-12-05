<?php

namespace App\Http\Controllers;

use App\Http\Requests\AutoSyncSettingsRequest;
use App\Http\Requests\DeviceRequest;
use App\Http\Resources\DeviceResource;
use App\Models\AttendanceLog;
use App\Models\Device;
use App\Models\Setting;
use App\Models\SyncLog;
use App\Services\DeviceActionStore;
use App\Services\DeviceSyncLock;
use App\Services\LogPusher;
use App\Services\SdkEnvironment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;

class DeviceController extends Controller
{
    public function index(SdkEnvironment $sdk, DeviceActionStore $actions): Response
    {
        $devices = null;
        // Newest payroll push per device (main's "Last push" line on the device card).
        $lastPush = SyncLog::where('type', 'push')->whereNotNull('device_id')->orderByDesc('id')->limit(200)->get()->unique('device_id')->keyBy('device_id');
        $load = function () use (&$devices) {
            return $devices ??= Device::withCount(['logs', 'users'])->orderBy('name')->get();
        };

        return Inertia::render('Devices/Index', [
            'devices' => fn () => $load()
                ->map(fn (Device $d) => (new DeviceResource($d, $actions->current($d->id), $lastPush->get($d->id)))->resolve())
                ->values()
                ->all(),
            'stats' => fn () => [
                'devices' => $load()->count(),
                'users' => (int) $load()->sum('users_count'),
                'records' => (int) $load()->sum('logs_count'),
                // Start of the day in the app timezone (Asia/Manila); punches are stored as device-local time.
                'today' => AttendanceLog::where('punched_at', '>=', now()->startOfDay())->count(),
            ],
            'problem' => fn () => $sdk->problem(),
            'sdkRegistered' => fn () => $sdk->registered(),
            // Derived from settings only; the payroll password never reaches PHP or the page.
            'payroll' => fn () => [
                'enabled' => Setting::get('push_enabled', '0') === '1',
                'configured' => LogPusher::normalizeUrl((string) Setting::get('push_url', '')) !== null
                    && trim((string) Setting::get('push_username', '')) !== '',
            ],
            'autoSync' => fn () => [
                'enabled' => Setting::get('auto_sync_enabled', '1') === '1',
                'minutes' => max(5, (int) Setting::get('auto_sync_minutes', 30)),
            ],
        ]);
    }

    public function registerSdk(SdkEnvironment $sdk): RedirectResponse
    {
        try {
            $sdk->register();

            return back()->with('ok', 'ZKTeco SDK registered.');
        } catch (\Throwable $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    public function store(DeviceRequest $request): RedirectResponse
    {
        Device::create($request->validated());

        return back()->with('ok', 'Device added.');
    }

    public function update(DeviceRequest $request, Device $device): RedirectResponse
    {
        $device->update($request->validated());

        return back()->with('ok', 'Device updated.');
    }

    public function destroy(Device $device, DeviceActionStore $actions): RedirectResponse
    {
        // Same lock as manual actions and auto-sync: a busy device cannot be deleted.
        $lock = DeviceSyncLock::for($device->id);
        if (! $lock->get()) {
            return back()->with('error', 'This device is busy (a sync or action is running). Try again when it finishes.');
        }

        try {
            $device->delete();
            $actions->forgetDevice($device->id);
        } finally {
            $lock->release();
        }

        return back()->with('ok', 'Device removed (local data deleted).');
    }

    /** Quick reachability probe, polled by the Devices page to show Connected: Yes/No. */
    public function status(Device $device): JsonResponse
    {
        $probe = @fsockopen($device->ip, $device->port, $errno, $errstr, 1);
        if ($probe) {
            fclose($probe);
        }

        return response()->json(['connected' => (bool) $probe]);
    }

    public function autoSyncSettings(AutoSyncSettingsRequest $request): RedirectResponse
    {
        $changes = [];
        $enabled = $request->boolean('enabled') ? '1' : '0';
        $minutes = $request->validated('minutes');
        if (Setting::get('auto_sync_enabled', '1') !== $enabled) {
            $changes[] = 'device auto-sync '.($enabled === '1' ? 'turned on' : 'turned off');
        }
        if ((string) Setting::get('auto_sync_minutes', 30) !== (string) $minutes) {
            $changes[] = "device auto-sync interval set to {$minutes} min";
        }
        Setting::put('auto_sync_enabled', $enabled);
        Setting::put('auto_sync_minutes', $minutes);
        if ($changes) {
            SyncLog::record('settings', 'info', ucfirst(implode(', ', $changes)).'.');
        }

        return back()->with('ok', 'Device auto-sync settings saved.');
    }

    public function toggleAuto(Device $device): RedirectResponse
    {
        $device->update(['auto_sync' => ! $device->auto_sync]);

        return back()->with('ok', 'Auto sync '.($device->auto_sync ? 'enabled' : 'disabled')." for {$device->name}.");
    }
}
