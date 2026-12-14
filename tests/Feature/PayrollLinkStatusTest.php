<?php

namespace Tests\Feature;

use App\Models\AttendanceLog;
use App\Models\Device;
use App\Models\Setting;
use App\Models\SyncLog;
use App\Services\LogPusher;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;

/** last_push.status (sent / failed / not_registered) and the page-level payroll prop. */
class PayrollLinkStatusTest extends DeviceTestCase
{
    private const URL = 'https://payroll.example.com';

    protected function setUp(): void
    {
        parent::setUp();
        Setting::put('push_enabled', '1');
        Setting::put('push_url', self::URL);
        Setting::put('push_username', 'sync-user');
        config(['sync.password' => 'TOP-SECRET-PW']);
    }

    private function deviceWithLog(string $name, string $serial): Device
    {
        $d = $this->makeDevice(['name' => $name, 'serial_number' => $serial]);
        AttendanceLog::create(['device_id' => $d->id, 'enroll_number' => '1', 'punched_at' => '2026-01-01 08:00:00']);

        return $d;
    }

    private function push(): void
    {
        app(LogPusher::class)->push(force: true);
    }

    private function lastPush(string $name = 'Front door'): ?array
    {
        $devices = $this->get('/devices')->assertOk()->viewData('page')['props']['devices'];

        return collect($devices)->firstWhere('name', $name)['last_push'];
    }

    public function test_unknown_device_404_is_not_registered(): void
    {
        $d = $this->deviceWithLog('Front door', 'SN-NEW');
        Http::fake([self::URL.'/*' => Http::response(['success' => false, 'message' => 'Unknown device.'], 404)]);

        $this->push();

        $this->assertSame('not_registered', SyncLog::where('type', 'push')->where('device_id', $d->id)->first()->reason);
        $lp = $this->lastPush();
        $this->assertSame('not_registered', $lp['status']);
        $this->assertFalse($lp['ok']);
        $this->assertSame(['status', 'ok', 'records', 'message', 'at'], array_keys($lp));
        $this->assertStringContainsString('404', $lp['message']);
        $this->assertStringEndsWith('+08:00', $lp['at']);
    }

    /** @return array<string, array{0: int, 1: string|array, 2: array}> status, body, headers */
    public static function otherFailures(): array
    {
        return [
            '404 with another body' => [404, ['message' => 'Not Found'], []],
            '404 with an empty body' => [404, '', []],
            '404 with an HTML body' => [404, '<html><body>Unknown device.</body></html>', []],
            '401' => [401, ['message' => 'Unauthenticated.'], []],
            '403' => [403, ['message' => 'Forbidden.'], []],
            '422' => [422, ['message' => 'The logs field is required.'], []],
            '429' => [429, ['message' => 'Too Many Attempts.'], []],
            '500' => [500, ['message' => 'Server Error'], []],
            '503' => [503, '', []],
            'redirect' => [302, '', ['Location' => 'https://elsewhere.example.com/api']],
            '200 with success false' => [200, ['success' => false, 'message' => 'nope'], []],
        ];
    }

    #[DataProvider('otherFailures')]
    public function test_other_failures_are_failed(int $status, string|array $body, array $headers): void
    {
        $this->deviceWithLog('Front door', 'SN-1');
        Http::fake([self::URL.'/*' => Http::response($body, $status, $headers)]);

        $this->push();

        $lp = $this->lastPush();
        $this->assertSame('failed', $lp['status']);
        $this->assertFalse($lp['ok']);
        $this->assertSame('failed', SyncLog::where('type', 'push')->first()->reason);
        // Proves which response answered (a 200 with success:false is reported as HTTP 200).
        $this->assertStringContainsString("HTTP {$status}", $lp['message']);
        Http::assertSentCount(1);
    }

    public function test_connection_error_is_failed(): void
    {
        $this->deviceWithLog('Front door', 'SN-1');
        Http::fake(fn () => throw new ConnectionException('cURL error 28: timed out'));

        $this->push();

        $this->assertSame('failed', $this->lastPush()['status']);
    }

    public function test_success_is_sent_with_record_count(): void
    {
        $d = $this->deviceWithLog('Front door', 'SN-1');
        AttendanceLog::create(['device_id' => $d->id, 'enroll_number' => '2', 'punched_at' => '2026-01-01 09:00:00']);
        Http::fake([self::URL.'/*' => Http::response(['success' => true])]);

        $this->push();

        $lp = $this->lastPush();
        $this->assertSame('sent', $lp['status']);
        $this->assertTrue($lp['ok']);
        $this->assertSame(2, $lp['records']);
        $this->assertNull(SyncLog::where('type', 'push')->first()->reason);
    }

    public function test_no_previous_push_is_null(): void
    {
        $this->makeDevice(['serial_number' => 'SN-1']);

        $this->assertNull($this->lastPush());
    }

    public function test_one_unregistered_device_does_not_change_the_other(): void
    {
        $this->deviceWithLog('A good', 'SN-GOOD');
        $this->deviceWithLog('B unknown', 'SN-BAD');
        Http::fake([self::URL.'/*' => fn (Request $r) => $r['deviceSerial'] === 'SN-BAD'
            ? Http::response(['success' => false, 'message' => 'Unknown device.'], 404)
            : Http::response(['success' => true])]);

        $this->push();

        $this->assertSame('sent', $this->lastPush('A good')['status']);
        $this->assertSame('not_registered', $this->lastPush('B unknown')['status']);
    }

    public function test_a_later_success_replaces_not_registered(): void
    {
        $this->deviceWithLog('Front door', 'SN-1');
        $registered = false;
        Http::fake([self::URL.'/*' => function () use (&$registered) {
            return $registered
                ? Http::response(['success' => true])
                : Http::response(['success' => false, 'message' => 'Unknown device.'], 404);
        }]);

        $this->push();
        $this->assertSame('not_registered', $this->lastPush()['status']);

        $registered = true;
        $this->push();

        $this->assertSame('sent', $this->lastPush()['status']);
    }

    public function test_old_error_rows_without_a_reason_read_as_failed(): void
    {
        $d = $this->makeDevice();
        SyncLog::create(['type' => 'push', 'level' => 'error', 'device_id' => $d->id, 'message' => 'old', 'records' => 0, 'created_at' => now()]);

        $this->assertSame('failed', $this->lastPush()['status']);
    }

    public function test_reason_column_is_nullable(): void
    {
        $this->assertTrue(Schema::hasColumn('sync_logs', 'reason'));
        SyncLog::record('settings', 'info', 'x');
        $this->assertNull(SyncLog::first()->reason);
    }

    public function test_payroll_prop_derives_off_not_configured_and_ready_without_secrets(): void
    {
        $payroll = fn () => $this->get('/devices')->viewData('page')['props']['payroll'];

        Setting::put('push_enabled', '0');
        $this->assertSame(['enabled' => false, 'configured' => true], $payroll());

        Setting::put('push_enabled', '1');
        Setting::put('push_url', '');
        $this->assertSame(['enabled' => true, 'configured' => false], $payroll());

        Setting::put('push_url', 'http://insecure.example.com');
        $this->assertSame(['enabled' => true, 'configured' => false], $payroll());

        Setting::put('push_url', self::URL);
        Setting::put('push_username', '  ');
        $this->assertSame(['enabled' => true, 'configured' => false], $payroll());

        Setting::put('push_username', 'sync-user');
        $this->assertSame(['enabled' => true, 'configured' => true], $payroll());

        $json = $this->get('/devices')->getContent();
        $this->assertStringNotContainsString('TOP-SECRET-PW', $json);
        $this->assertStringNotContainsString('sync-user', $json);
        $this->assertStringNotContainsString('payroll.example.com', $json);
    }

    public function test_payroll_prop_is_part_of_the_page_and_partial_reloadable(): void
    {
        $this->get('/devices')->assertInertia(fn (Assert $p) => $p->has('payroll.enabled')->has('payroll.configured'));

        $props = $this->get('/devices', $this->inertia([
            'X-Inertia-Partial-Component' => 'Devices/Index',
            'X-Inertia-Partial-Data' => 'payroll',
        ]))->json('props');
        $this->assertSame(['enabled' => true, 'configured' => true], $props['payroll']);
    }
}
