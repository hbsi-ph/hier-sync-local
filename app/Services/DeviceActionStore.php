<?php

namespace App\Services;

use App\Enums\DeviceAction;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;

/**
 * State of device actions (manual and auto-sync) in the cache.
 *
 * device-action:{id}              {device_id, action, status, message, started_at, finished_at}
 * device-action-current:{device}  id of the latest action started for that device
 *
 * The first final status wins: once an entry is no longer "running" it is never overwritten.
 */
class DeviceActionStore
{
    public const STALE_AFTER_SECONDS = DeviceSyncLock::TTL_SECONDS;

    /** A running entry outlives the stale threshold so a poll can still report the timeout error. */
    public const RUNNING_TTL_SECONDS = 7200;

    public const FINISHED_TTL_SECONDS = 3600;

    public const STALE_MESSAGE = 'Action timed out or was interrupted.';

    /** @param string|null $lockOwner owner token of the device lock held for this action (used only for stale recovery) */
    public function start(int $deviceId, DeviceAction $action, string $id, ?string $lockOwner = null): array
    {
        $state = [
            'device_id' => $deviceId,
            'action' => $action->value,
            'status' => 'running',
            'message' => null,
            'started_at' => now()->toIso8601String(),
            'finished_at' => null,
        ];

        Cache::put($this->key($id), $state, self::RUNNING_TTL_SECONDS);
        Cache::put($this->currentKey($deviceId), $id, self::RUNNING_TTL_SECONDS);
        if ($lockOwner !== null) {
            Cache::put($this->ownerKey($id), $lockOwner, self::RUNNING_TTL_SECONDS);
        }

        return $state;
    }

    /** The entry for an id, with the stale rule applied. */
    public function find(string $id): ?array
    {
        $state = Cache::get($this->key($id));
        if (! is_array($state)) {
            return null;
        }

        if ($state['status'] === 'running' && $this->isStale($state)) {
            if ($this->finish($id, 'error', self::STALE_MESSAGE)) {
                $this->releaseStaleLock($id, (int) $state['device_id']);
            }
            $state = Cache::get($this->key($id)) ?? $state;
        }

        return $state;
    }

    /** @return array{id: string, action: string}|null the running action of a device, if any */
    public function current(int $deviceId): ?array
    {
        $id = Cache::get($this->currentKey($deviceId));
        if (! is_string($id)) {
            return null;
        }

        $state = $this->find($id);
        if ($state === null || $state['status'] !== 'running') {
            return null;
        }

        return ['id' => $id, 'action' => $state['action']];
    }

    /** Records the final status. Returns false when the entry is gone or already final (first wins). */
    public function finish(string $id, string $status, ?string $message): bool
    {
        return Cache::lock("device-action-write:{$id}", 10)->block(3, function () use ($id, $status, $message) {
            $state = Cache::get($this->key($id));
            if (! is_array($state) || $state['status'] !== 'running') {
                return false;
            }

            $state['status'] = $status;
            $state['message'] = $message;
            $state['finished_at'] = now()->toIso8601String();
            Cache::put($this->key($id), $state, self::FINISHED_TTL_SECONDS);

            return true;
        });
    }

    public function forget(string $id, int $deviceId): void
    {
        Cache::forget($this->key($id));
        Cache::forget($this->ownerKey($id));
        if (Cache::get($this->currentKey($deviceId)) === $id) {
            Cache::forget($this->currentKey($deviceId));
        }
    }

    public function forgetDevice(int $deviceId): void
    {
        $id = Cache::get($this->currentKey($deviceId));
        if (is_string($id)) {
            Cache::forget($this->key($id));
        }
        Cache::forget($this->currentKey($deviceId));
    }

    private function isStale(array $state): bool
    {
        $startedAt = CarbonImmutable::parse($state['started_at']);

        // started_at has whole-second precision, so compare at whole seconds: never reported before 30:00.
        return $startedAt->lt(now()->startOfSecond()->subSeconds(self::STALE_AFTER_SECONDS));
    }

    /**
     * Frees the lock the stale action itself took, by its owner token. A lock now held by anyone else
     * (a newer action, auto-sync, a delete) has a different token and is left alone.
     */
    private function releaseStaleLock(string $id, int $deviceId): void
    {
        $owner = Cache::get($this->ownerKey($id));
        if (is_string($owner)) {
            DeviceSyncLock::for($deviceId, $owner)->release();
        }
    }

    private function key(string $id): string
    {
        return "device-action:{$id}";
    }

    private function ownerKey(string $id): string
    {
        return "device-action-owner:{$id}";
    }

    private function currentKey(int $deviceId): string
    {
        return "device-action-current:{$deviceId}";
    }
}
