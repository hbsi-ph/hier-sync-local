<?php

namespace Tests\Feature;

use App\Enums\DeviceAction;
use App\Models\AttendanceLog;
use App\Models\Device;
use App\Models\Setting;
use App\Services\DeviceSyncLock;
use App\Services\SdkEnvironment;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\DeviceTestCase;
use Tests\Support\FakeSdkEnvironment;

class DevicesPageTest extends DeviceTestCase
{
    private function log(Device $d, string $when, string $enroll = '1'): void
    {
        AttendanceLog::insert(['device_id' => $d->id, 'enroll_number' => $enroll, 'punched_at' => $when, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function props(): array
    {
        return $this->get('/devices')->assertOk()->viewData('page')['props'];
    }

    public function test_renders_component_with_exact_device_shape(): void
    {
        $d = $this->makeDevice(['name' => 'B', 'serial_number' => 'S1']);
        $this->log($d, '2026-01-01 10:00:00');
        $d->users()->create(['enroll_number' => '1', 'name' => 'A']);

        $this->get('/devices')->assertInertia(fn (Assert $page) => $page
            ->component('Devices/Index')
            ->has('devices', 1, fn (Assert $p) => $p
                ->where('id', $d->id)->where('name', 'B')->where('ip', '192.168.1.201')
                ->where('port', 4370)->where('machine_number', 1)->where('serial_number', 'S1')
                ->where('auto_sync', true)->where('users_count', 1)->where('logs_count', 1)
                ->where('last_synced_at', null)->where('last_sync_attempt_at', null)
                ->where('last_sync_ok', null)->where('last_sync_message', null)
                ->where('sync_failures', 0)->where('last_push', null)
                ->where('running_action', null))
            ->where('stats', ['devices' => 1, 'users' => 1, 'records' => 1, 'today' => 0])
            ->where('problem', null)->where('sdkRegistered', true)
            ->where('autoSync', ['enabled' => true, 'minutes' => 30]));
    }

    public function test_devices_are_ordered_by_name(): void
    {
        foreach (['c', 'a', 'b'] as $n) {
            $this->makeDevice(['name' => $n]);
        }
        $this->assertSame(['a', 'b', 'c'], array_column($this->props()['devices'], 'name'));
    }

    public function test_dates_are_iso8601_with_manila_offset(): void
    {
        $this->makeDevice(['last_synced_at' => '2026-12-04 09:30:00', 'last_sync_attempt_at' => '2026-12-04 09:31:00']);
        $device = $this->props()['devices'][0];
        $this->assertSame('2026-12-04T09:30:00+08:00', $device['last_synced_at']);
        $this->assertSame('2026-12-04T09:31:00+08:00', $device['last_sync_attempt_at']);
    }

    public function test_empty_database(): void
    {
        $props = $this->props();
        $this->assertSame([], $props['devices']);
        $this->assertSame(['devices' => 0, 'users' => 0, 'records' => 0, 'today' => 0], $props['stats']);
    }

    public function test_today_counts_from_midnight_in_manila(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 0, 30));
        $d = $this->makeDevice();
        $this->log($d, '2026-12-03 23:59:59', '1');
        $this->log($d, '2026-12-04 00:00:00', '2');
        $this->log($d, '2026-12-04 00:15:00', '3');
        $this->assertSame(2, $this->props()['stats']['today']);
    }

    public function test_today_early_hours_regression(): void
    {
        // 07:00 Manila is still 2026-12-03 23:00 UTC.
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 7, 0));
        $d = $this->makeDevice();
        $this->log($d, '2026-12-03 22:00:00', '1');
        $this->log($d, '2026-12-04 01:00:00', '2');
        $this->assertSame(1, $this->props()['stats']['today']);
    }

    public function test_problem_and_sdk_registered_come_from_the_environment_checker(): void
    {
        $this->app->instance(SdkEnvironment::class, new FakeSdkEnvironment('bridge missing', false));
        $props = $this->props();
        $this->assertSame('bridge missing', $props['problem']);
        $this->assertFalse($props['sdkRegistered']);
    }

    public function test_auto_sync_settings(): void
    {
        Setting::put('auto_sync_enabled', '0');
        Setting::put('auto_sync_minutes', 2);
        $this->assertSame(['enabled' => false, 'minutes' => 5], $this->props()['autoSync']);
        Setting::put('auto_sync_minutes', 10);
        $this->assertSame(['enabled' => false, 'minutes' => 10], $this->props()['autoSync']);
        Setting::put('auto_sync_minutes', 120);
        $this->assertSame(['enabled' => false, 'minutes' => 120], $this->props()['autoSync']);
    }

    public function test_shared_props(): void
    {
        config(['app.version' => '2.3.4']);
        $this->withSession(['ok' => 'Saved'])->get('/devices')->assertInertia(fn (Assert $p) => $p
            ->where('flash', ['ok' => 'Saved', 'error' => null])
            ->where('appVersion', '2.3.4')
            ->has('errors'));
    }

    public function test_app_version_comes_from_package_json(): void
    {
        $this->assertSame(json_decode(file_get_contents(base_path('package.json')), true)['version'], config('app.version'));
    }

    public function test_timezone_config_defaults_to_manila(): void
    {
        $this->assertSame('Asia/Manila', config('app.timezone'));
    }

    public function test_running_action_lifecycle(): void
    {
        $a = $this->makeDevice(['name' => 'a']);
        $this->makeDevice(['name' => 'b']);

        $id = $this->postJson("/devices/{$a->id}/actions", ['action' => 'sync-logs'])->json('id');
        $devices = $this->props()['devices'];
        $this->assertSame(['id' => $id, 'action' => 'sync-logs'], $devices[0]['running_action']);
        $this->assertNull($devices[1]['running_action']);

        $this->store()->finish($id, 'ok', 'done');
        $this->assertNull($this->props()['devices'][0]['running_action']);
    }

    public function test_running_action_for_auto_sync(): void
    {
        $a = $this->makeDevice();
        $id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        $this->store()->start($a->id, DeviceAction::AutoSync, $id);
        $this->assertSame(['id' => $id, 'action' => 'auto-sync'], $this->props()['devices'][0]['running_action']);
    }

    public function test_stale_running_action_is_cleared_and_lock_released(): void
    {
        $a = $this->makeDevice();
        $this->postJson("/devices/{$a->id}/actions", ['action' => 'test'])->assertStatus(202);
        $this->travel(31)->minutes();

        $this->assertNull($this->props()['devices'][0]['running_action']);
        $this->assertTrue(DeviceSyncLock::for($a->id)->get());
    }

    public function test_running_action_still_shown_when_lock_is_free_but_entry_not_stale(): void
    {
        $a = $this->makeDevice();
        $id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
        $this->store()->start($a->id, DeviceAction::SyncLogs, $id);
        $this->assertSame($id, $this->props()['devices'][0]['running_action']['id']);
    }

    public function test_lock_held_without_entry_gives_null_running_action(): void
    {
        $a = $this->makeDevice();
        DeviceSyncLock::for($a->id)->get();
        $this->assertNull($this->props()['devices'][0]['running_action']);
    }

    public function test_query_count_is_constant(): void
    {
        foreach (range(1, 20) as $i) {
            $this->makeDevice(['name' => "d{$i}"]);
        }
        DB::enableQueryLog();
        $this->get('/devices')->assertOk();
        $with20 = count(DB::getQueryLog());
        DB::flushQueryLog();
        Device::query()->delete();
        $this->makeDevice();
        DB::flushQueryLog();
        $this->get('/devices')->assertOk();
        $this->assertSame($with20, count(DB::getQueryLog()));
    }

    public function test_partial_reload_returns_only_requested_props(): void
    {
        $this->makeDevice();
        $response = $this->get('/devices', $this->inertia([
            'X-Inertia-Partial-Component' => 'Devices/Index',
            'X-Inertia-Partial-Data' => 'devices,stats',
        ]))->assertOk();
        $props = $response->json('props');
        $this->assertArrayHasKey('devices', $props);
        $this->assertArrayHasKey('stats', $props);
        $this->assertArrayNotHasKey('problem', $props);
        $this->assertArrayNotHasKey('sdkRegistered', $props);
        $this->assertArrayNotHasKey('autoSync', $props);
    }

    public function test_stale_asset_version_returns_409_location(): void
    {
        // Inertia only compares versions when a manifest exists (public/build after npm run build).
        if (! file_exists(public_path('build/manifest.json'))) {
            $this->markTestSkipped('No Vite manifest present.');
        }
        $this->get('/devices', $this->inertia(['X-Inertia-Version' => 'old']))
            ->assertStatus(409)->assertHeader('X-Inertia-Location');
    }
}
