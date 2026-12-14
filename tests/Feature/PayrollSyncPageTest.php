<?php

namespace Tests\Feature;

use App\Models\AttendanceLog;
use App\Models\Setting;
use Carbon\Carbon;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\DeviceTestCase;

class PayrollSyncPageTest extends DeviceTestCase
{
    private function props(): array
    {
        $response = $this->get('/payroll-sync')->assertOk();

        return $response->viewData('page')['props'];
    }

    private function punch(?int $deviceId, array $over = []): AttendanceLog
    {
        static $n = 0;

        return AttendanceLog::create($over + ['device_id' => $deviceId, 'enroll_number' => (string) ++$n, 'punched_at' => now()->subDay()]);
    }

    public function test_renders_the_inertia_page_with_exactly_the_documented_props(): void
    {
        $this->get('/payroll-sync')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('PayrollSync/Index')
            ->has('flash')
            ->has('appVersion')
            ->where('interval', 2)
            ->where('push', ['enabled' => false, 'configured' => false])
            ->where('last', ['at' => null, 'ok' => null, 'message' => null, 'nextAttemptAt' => null])
            ->where('unsent', 0)
            ->where('waitingForSerial', 0));

        $keys = array_keys($this->props());
        foreach (['rejected', 'lastOk', 'lastAt', 'lastMessage', 'nextAttempt', 'noSerial', 'httpAllowed', 'enabled', 'url', 'username', 'configured'] as $gone) {
            $this->assertNotContains($gone, $keys);
        }
        foreach (['interval', 'push', 'last', 'unsent', 'waitingForSerial'] as $kept) {
            $this->assertContains($kept, $keys);
        }
    }

    public function test_props_are_lazy_and_work_in_a_partial_reload(): void
    {
        $this->punch($this->makeDevice(['serial_number' => 'S1'])->id);

        $this->get('/payroll-sync', $this->inertia([
            'X-Inertia-Partial-Component' => 'PayrollSync/Index',
            'X-Inertia-Partial-Data' => 'unsent,last',
        ]))->assertOk()->assertJsonPath('props.unsent', 1)->assertJsonPath('props.last.ok', null)->assertJsonMissingPath('props.push');
    }

    public function test_last_push_ok_uses_the_app_timezone_offset(): void
    {
        Setting::put('push_last_at', '2026-12-05 09:00:00');
        Setting::put('push_last_ok', '1');
        Setting::put('push_last_message', 'Sent 3 record(s).');

        $this->assertSame(
            ['at' => '2026-12-05T09:00:00+08:00', 'ok' => true, 'message' => 'Sent 3 record(s).', 'nextAttemptAt' => null],
            $this->props()['last'],
        );
    }

    public function test_failed_push_with_a_scheduled_retry_exposes_the_next_attempt(): void
    {
        $next = time() + 120;
        Setting::put('push_last_at', now()->toDateTimeString());
        Setting::put('push_last_ok', '0');
        Setting::put('push_last_message', 'Server answered HTTP 500.');
        Setting::put('push_next_attempt_at', $next);

        $last = $this->props()['last'];

        $this->assertFalse($last['ok']);
        $this->assertSame(Carbon::createFromTimestamp($next, 'Asia/Manila')->toIso8601String(), $last['nextAttemptAt']);
        $this->assertStringEndsWith('+08:00', $last['nextAttemptAt']);
        $this->assertGreaterThan(time(), Carbon::parse($last['nextAttemptAt'])->getTimestamp());
    }

    public function test_next_attempt_is_null_when_in_the_past_zero_or_not_failed(): void
    {
        Setting::put('push_last_ok', '0');
        Setting::put('push_next_attempt_at', time() - 5);
        $this->assertNull($this->props()['last']['nextAttemptAt']);

        Setting::put('push_next_attempt_at', 0);
        $this->assertNull($this->props()['last']['nextAttemptAt']);

        Setting::put('push_next_attempt_at', time() + 300);
        Setting::put('push_last_ok', '1');
        $this->assertNull($this->props()['last']['nextAttemptAt']);
    }

    public function test_next_attempt_is_null_when_never_run(): void
    {
        Setting::put('push_next_attempt_at', time() + 300);

        $last = $this->props()['last'];

        $this->assertNull($last['ok']);
        $this->assertNull($last['nextAttemptAt']);
    }

    public function test_message_is_returned_as_stored_or_null(): void
    {
        $long = str_repeat('x', 239).'…';
        Setting::put('push_last_ok', '0');
        Setting::put('push_last_message', $long);
        $this->assertSame($long, $this->props()['last']['message']);

        Setting::put('push_last_message', '');
        $this->assertNull($this->props()['last']['message']);
    }

    public function test_push_flags_match_the_devices_page_for_every_combination(): void
    {
        $this->makeDevice();
        foreach (['0', '1'] as $enabled) {
            foreach (['https://pay.example.com', 'http://pay.example.com', 'not a url', ''] as $url) {
                foreach (['', '  ', 'sync-user'] as $username) {
                    Setting::put('push_enabled', $enabled);
                    Setting::put('push_url', $url);
                    Setting::put('push_username', $username);

                    $devices = $this->get('/devices')->viewData('page')['props']['payroll'];
                    $mine = $this->props()['push'];

                    $this->assertSame($devices, $mine, "enabled={$enabled} url={$url} username='{$username}'");
                    $this->assertSame($enabled === '1', $mine['enabled']);
                    $this->assertSame($url === 'https://pay.example.com' && trim($username) !== '', $mine['configured']);
                }
            }
        }
    }

    public function test_configured_with_push_off(): void
    {
        Setting::put('push_url', 'https://pay.example.com');
        Setting::put('push_username', 'sync-user');

        $this->assertSame(['enabled' => false, 'configured' => true], $this->props()['push']);
    }

    public function test_interval_is_clamped(): void
    {
        foreach ([['0', 1], ['7', 7], ['999', 60], ['abc', 1]] as [$stored, $expected]) {
            Setting::put('push_interval', $stored);
            $this->assertSame($expected, $this->props()['interval'], "stored {$stored}");
        }
    }

    public function test_unsent_counts_only_unsent_rows_without_a_push_error(): void
    {
        $a = $this->makeDevice(['serial_number' => 'S1']);
        $b = $this->makeDevice(['name' => 'B', 'serial_number' => 'S2']);
        $this->punch($a->id);
        $this->punch($b->id);
        $this->punch($a->id, ['sent_at' => now()]);
        $this->punch($a->id, ['push_error' => 'bad']);

        $this->assertSame(2, $this->props()['unsent']);
    }

    public function test_waiting_for_serial_counts_unsent_rows_of_devices_without_a_serial(): void
    {
        $none = $this->makeDevice(['serial_number' => null]);
        $empty = $this->makeDevice(['name' => 'E', 'serial_number' => '']);
        $has = $this->makeDevice(['name' => 'H', 'serial_number' => 'S3']);
        $this->punch($none->id);
        $this->punch($empty->id);
        $this->punch($has->id);
        $this->punch($none->id, ['sent_at' => now()]);
        $this->punch($none->id, ['push_error' => 'bad']);

        $props = $this->props();

        $this->assertSame(2, $props['waitingForSerial']);
        $this->assertSame(3, $props['unsent']);
    }

    public function test_the_password_and_credentials_never_reach_the_page(): void
    {
        config(['sync.password' => 's3cret']);
        Setting::put('push_enabled', '1');
        Setting::put('push_url', 'https://pay.example.com');
        Setting::put('push_username', 'sync-user');

        $response = $this->get('/payroll-sync')->assertOk();

        $html = $response->getContent();
        $this->assertStringNotContainsString('s3cret', $html);
        $this->assertStringNotContainsString('sync-user', $html);
        $this->assertStringNotContainsString('pay.example.com', $html);
    }

    public function test_retry_rejected_route_is_gone(): void
    {
        $this->post('/payroll-sync/retry-rejected')->assertStatus(404);
        $this->assertFalse(app('router')->has('sync.retry-rejected'));
    }
}
