<?php

namespace Tests\Support;

use App\Services\ZkemClient;
use Carbon\Carbon;
use RuntimeException;

/** Stands in for the SDK bridge; configure through the public statics (reset in DeviceTestCase). */
class FakeZkemClient extends ZkemClient
{
    public static ?string $connectError = null;

    public static ?string $serial = 'SN-123';

    public static bool $syncTimeResult = true;

    public static array $users = [];

    public static array $rows = [];

    public static int $connects = 0;

    public static function reset(): void
    {
        self::$connectError = null;
        self::$serial = 'SN-123';
        self::$syncTimeResult = true;
        self::$users = [];
        self::$rows = [];
        self::$connects = 0;
    }

    public function connect(string $ip, int $port = 4370): static
    {
        self::$connects++;
        if (self::$connectError !== null) {
            throw new RuntimeException(self::$connectError);
        }

        return $this;
    }

    public function serialNumber(): ?string
    {
        return self::$serial;
    }

    public function deviceTime(): ?Carbon
    {
        return Carbon::parse('2026-12-04 08:00:00');
    }

    public function syncTime(): bool
    {
        return self::$syncTimeResult;
    }

    public function users(): array
    {
        return self::$users;
    }

    public function attendance(): array
    {
        return array_map(fn ($r) => [
            'enroll_number' => $r[0],
            'punched_at' => Carbon::parse($r[1]),
            'verify_mode' => 1,
            'in_out_mode' => 0,
            'work_code' => 0,
        ], self::$rows);
    }
}
