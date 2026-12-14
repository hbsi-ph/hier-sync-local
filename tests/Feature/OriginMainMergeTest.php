<?php

namespace Tests\Feature;

use App\Enums\DeviceAction;
use App\Models\SyncLog;
use App\Services\DeviceActionRunner;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Tests\DeviceTestCase;
use Tests\Support\FakeZkemClient;

/** Main's behaviour (back-off, quiet repeats, pull_users history, last push) running through our action layer. */
class OriginMainMergeTest extends DeviceTestCase
{
    public function test_auto_sync_keeps_the_failure_backoff_and_logs_a_repeat_failure_once(): void
    {
        FakeZkemClient::$connectError = 'unreachable';
        $device = $this->makeDevice();
        $device->update(['last_sync_attempt_at' => now()->subMinutes(3), 'last_sync_ok' => false, 'sync_failures' => 1]);

        Artisan::call('devices:auto-sync');
        $this->assertSame(1, $device->fresh()->sync_failures, 'inside the 5 minute back-off');
        $this->assertSame(0, FakeZkemClient::$connects);

        $device->update(['last_sync_attempt_at' => now()->subMinutes(6)]);
        Artisan::call('devices:auto-sync');

        $this->assertSame(2, $device->fresh()->sync_failures);
        $this->assertSame(0, SyncLog::where('type', 'device_sync')->count(), 'a repeated failure stays quiet');
        $entry = Cache::get('device-action:'.Cache::get("device-action-current:{$device->id}"));
        $this->assertSame(['auto-sync', 'error'], [$entry['action'], $entry['status']]);
    }

    public function test_forced_run_logs_failures_every_time(): void
    {
        FakeZkemClient::$connectError = 'unreachable';
        $device = $this->makeDevice();
        $device->update(['last_sync_ok' => false, 'sync_failures' => 2]);

        Artisan::call('devices:auto-sync', ['--force' => true]);

        $this->assertSame(1, SyncLog::where('type', 'device_sync')->count());
    }

    public function test_pull_users_is_written_to_the_activity_history(): void
    {
        $device = $this->makeDevice();
        FakeZkemClient::$users = [['enroll_number' => '1', 'name' => 'A', 'card_number' => '', 'privilege' => 0, 'enabled' => true]];

        app(DeviceActionRunner::class)->run($device, DeviceAction::SyncUsers);
        $this->assertSame(1, SyncLog::where('type', 'pull_users')->where('level', 'success')->where('records', 1)->count());

        FakeZkemClient::$connectError = 'down';
        try {
            app(DeviceActionRunner::class)->run($device, DeviceAction::SyncUsers);
            $this->fail('expected the connection error to propagate');
        } catch (\RuntimeException) {
        }
        $this->assertSame(1, SyncLog::where('type', 'pull_users')->where('level', 'error')->count());
    }

    public function test_devices_page_exposes_failures_and_the_latest_push(): void
    {
        $device = $this->makeDevice();
        $device->update(['sync_failures' => 3]);
        SyncLog::record('push', 'error', 'old failure', $device);
        SyncLog::record('push', 'success', 'Sent', $device, 12);

        $props = $this->get('/devices')->assertOk()->viewData('page')['props']['devices'][0];

        $this->assertSame(3, $props['sync_failures']);
        $this->assertTrue($props['last_push']['ok']);
        $this->assertSame(12, $props['last_push']['records']);
        $this->assertMatchesRegularExpression('/\+08:00$/', $props['last_push']['at']);
    }

    public function test_changing_the_auto_sync_settings_is_logged(): void
    {
        $this->post('/auto-sync', ['enabled' => false, 'minutes' => 10])->assertSessionHasNoErrors();

        $this->assertSame(1, SyncLog::where('type', 'settings')->where('message', 'like', '%auto-sync turned off%interval set to 10 min%')->count());
    }
}
