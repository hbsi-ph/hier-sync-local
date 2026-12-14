<?php

namespace App\Services;

use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;

/**
 * The single per-device mutual-exclusion lock shared by manual actions, auto-sync and delete.
 * It lives in the default cache store (the desktop shell sets CACHE_STORE=file, which is
 * cross-process).
 */
class DeviceSyncLock
{
    /** Lock TTL and the stale-action threshold are the same on purpose. */
    public const TTL_SECONDS = 1800;

    public static function name(int $deviceId): string
    {
        return "device-sync:{$deviceId}";
    }

    /** A lock handle; pass $owner to act as an existing owner (handoff from the controller to the child). */
    public static function for(int $deviceId, ?string $owner = null): Lock
    {
        return $owner === null
            ? Cache::lock(self::name($deviceId), self::TTL_SECONDS)
            : Cache::restoreLock(self::name($deviceId), $owner);
    }

    /** Releases whoever holds the lock. Not used by application code (stale recovery releases by owner token); kept for tests and manual maintenance. */
    public static function forceRelease(int $deviceId): void
    {
        Cache::lock(self::name($deviceId))->forceRelease();
    }
}
