<?php

namespace App\Console\Commands;

use App\Enums\DeviceAction;
use App\Models\Device;
use App\Models\Setting;
use App\Services\DeviceActionRunner;
use App\Services\DeviceActionStore;
use App\Services\DeviceSyncLock;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class AutoSyncDevices extends Command
{
    protected $signature = 'devices:auto-sync {--force : Ignore the interval and the enabled switch}';

    protected $description = 'Pull attendance logs from every device that is due for an automatic sync';

    public function handle(DeviceActionRunner $runner, DeviceActionStore $actions): int
    {
        if (! $this->option('force') && Setting::get('auto_sync_enabled', '1') !== '1') {
            return self::SUCCESS;
        }

        $minutes = max(30, (int) Setting::get('auto_sync_minutes', 30));

        // The desktop shell ticks every minute; skip if a previous run is still going.
        $lock = Cache::lock('devices-auto-sync', 600);
        if (! $lock->get()) {
            return self::SUCCESS;
        }

        try {
            Device::where('auto_sync', true)->orderBy('id')->get()
                ->filter(fn (Device $d) => $this->isDue($d, $minutes))
                ->each(fn (Device $d) => $this->syncDevice($d, $minutes, $runner, $actions));
        } finally {
            $lock->release();
        }

        return self::SUCCESS;
    }

    private function isDue(Device $d, int $minutes): bool
    {
        return $this->option('force')
            || ! $d->last_sync_attempt_at
            || $d->last_sync_attempt_at->lte(now()->subMinutes($minutes));
    }

    private function syncDevice(Device $d, int $minutes, DeviceActionRunner $runner, DeviceActionStore $actions): void
    {
        // A manual action holds the device: skip without touching last_sync_attempt_at (retried next tick).
        $deviceLock = DeviceSyncLock::for($d->id);
        if (! $deviceLock->get()) {
            $this->line("{$d->name}: skipped (busy)");

            return;
        }

        try {
            // A manual sync may have finished while earlier devices were syncing.
            $d->refresh();
            if (! $this->isDue($d, $minutes)) {
                return;
            }

            $id = (string) Str::uuid();
            $actions->start($d->id, DeviceAction::AutoSync, $id, $deviceLock->owner());

            try {
                $result = $runner->syncLogs($d);
            } catch (\Throwable $e) {
                $result = ['status' => 'error', 'message' => $e->getMessage()];
            }

            $actions->finish($id, $result['status'], $result['message']);
            $this->line("{$d->name}: {$result['message']}");
        } finally {
            $deviceLock->release();
        }
    }
}
