<?php

namespace Tests\Feature;

use App\Enums\DeviceAction;
use App\Services\DeviceActionLauncher;
use App\Services\DeviceActionStore;
use App\Services\DeviceSyncLock;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Tests\DeviceTestCase;
use Tests\Support\FakeZkemClient;

class DeviceActionsApiTest extends DeviceTestCase
{
    private const UUID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

    private function start(int $deviceId, string $action = 'sync-logs')
    {
        return $this->postJson("/devices/{$deviceId}/actions", ['action' => $action]);
    }

    /** Runs the child process synchronously, as the detached process would. */
    private function runChild(int $deviceId, string $action, string $id, ?string $owner = null): int
    {
        $owner ? putenv(DeviceActionLauncher::OWNER_ENV.'='.$owner) : putenv(DeviceActionLauncher::OWNER_ENV);
        try {
            return Artisan::call('devices:run', ['device' => $deviceId, 'action' => $action, 'id' => $id]);
        } finally {
            putenv(DeviceActionLauncher::OWNER_ENV);
        }
    }

    public function test_start_returns_202_and_writes_state_before_responding(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0));
        $d = $this->makeDevice();

        $response = $this->start($d->id)->assertStatus(202)->assertJsonPath('status', 'running');
        $id = $response->json('id');
        $this->assertTrue(Str::isUuid($id));

        $state = Cache::get("device-action:{$id}");
        $this->assertSame(['device_id' => $d->id, 'action' => 'sync-logs', 'status' => 'running', 'message' => null,
            'started_at' => '2026-12-04T10:00:00+08:00', 'finished_at' => null], $state);

        // A running entry is still readable after the stale threshold and after 59 minutes.
        $this->travel(1801)->seconds();
        $this->assertNotNull(Cache::get("device-action:{$id}"));
        $this->travel(27)->minutes();
        $this->assertNotNull(Cache::get("device-action:{$id}"));
    }

    public function test_all_four_actions_are_accepted(): void
    {
        $d = $this->makeDevice();
        foreach (DeviceAction::requestable() as $action) {
            $id = $this->start($d->id, $action)->assertStatus(202)->json('id');
            $this->store()->finish($id, 'ok', 'x');
            DeviceSyncLock::forceRelease($d->id);
        }
        $this->assertCount(4, $this->spawner->spawned);
    }

    public function test_invalid_actions_are_422_and_leave_nothing_behind(): void
    {
        $d = $this->makeDevice();
        foreach (['rm', '', null, ['sync-logs'], 'SYNC-LOGS', 'auto-sync'] as $bad) {
            $this->postJson("/devices/{$d->id}/actions", ['action' => $bad])
                ->assertStatus(422)->assertJsonValidationErrors('action');
        }
        $this->postJson("/devices/{$d->id}/actions")->assertStatus(422);
        $this->assertSame([], $this->spawner->spawned);
        $this->assertTrue(DeviceSyncLock::for($d->id)->get());
        $this->assertNull($this->store()->current($d->id));
    }

    public function test_422_json_even_without_accept_header(): void
    {
        $d = $this->makeDevice();
        $this->post("/devices/{$d->id}/actions", ['action' => 'nope'])->assertStatus(422)->assertJsonStructure(['message', 'errors' => ['action']]);
    }

    public function test_unknown_device_is_404(): void
    {
        $this->start(999)->assertNotFound();
        $this->assertSame([], $this->spawner->spawned);
    }

    public function test_spawn_command_line(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id, 'test')->json('id');

        $spawn = $this->spawner->spawned[0];
        $php = (new DeviceActionLauncher($this->spawner))->phpBinary();
        $this->assertSame([
            $php, '-c', base_path('desktop/php.ini'), '-d', 'extension_dir='.dirname($php).DIRECTORY_SEPARATOR.'ext',
            'artisan', 'devices:run', (string) $d->id, 'test', $id,
        ], $spawn['command']);
        $this->assertSame(base_path(), $spawn['cwd']);
        $this->assertArrayHasKey(DeviceActionLauncher::OWNER_ENV, $spawn['env']);
        if (PHP_OS_FAMILY === 'Windows') {
            $this->assertStringEndsWith('php.exe', strtolower($php));
        }
    }

    public function test_second_start_on_same_device_is_409_but_other_device_is_fine(): void
    {
        $a = $this->makeDevice(['name' => 'a']);
        $b = $this->makeDevice(['name' => 'b']);
        $first = $this->start($a->id)->json('id');

        $this->start($a->id, 'test')->assertStatus(409)->assertJsonPath('id', $first)->assertJsonStructure(['message', 'id']);
        $this->assertCount(1, $this->spawner->spawned);
        $this->assertSame('running', Cache::get("device-action:{$first}")['status']);

        $this->start($b->id)->assertStatus(202);
    }

    public function test_409_when_auto_sync_runs_on_the_device(): void
    {
        $d = $this->makeDevice();
        DeviceSyncLock::for($d->id)->get();
        $this->store()->start($d->id, DeviceAction::AutoSync, self::UUID);

        $this->start($d->id)->assertStatus(409)->assertJsonPath('id', self::UUID);
        $this->assertSame([], $this->spawner->spawned);
        $this->getJson("/devices/{$d->id}/actions/".self::UUID)->assertExactJson(['status' => 'running', 'message' => null]);
    }

    public function test_409_with_null_id_when_lock_held_without_entry(): void
    {
        $d = $this->makeDevice();
        $holder = DeviceSyncLock::for($d->id);
        $holder->get();

        $response = $this->start($d->id)->assertStatus(409);
        $this->assertSame(['message', 'id'], array_keys($response->json()));
        $this->assertNull($response->json('id'));
        $this->assertNotSame('', $response->json('message'));
        $this->assertSame([], $this->spawner->spawned);
        $this->assertTrue(DeviceSyncLock::for($d->id, $holder->owner())->release());
    }

    public function test_spawn_failure_gives_500_and_releases_everything(): void
    {
        $d = $this->makeDevice();
        $this->spawner->failWith = 'boom';

        $this->start($d->id)->assertStatus(500)->assertExactJson(['message' => 'Could not start the action: boom']);
        $this->assertNull($this->store()->current($d->id));

        $this->spawner->failWith = null;
        $this->start($d->id)->assertStatus(202);
    }

    public function test_poll_running_finished_and_unknown(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id)->json('id');
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertOk()->assertExactJson(['status' => 'running', 'message' => null]);

        $this->store()->finish($id, 'error', 'bad');
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertOk()->assertExactJson(['status' => 'error', 'message' => 'bad']);

        $this->getJson("/devices/{$d->id}/actions/".self::UUID)->assertNotFound();
        $this->getJson("/devices/{$d->id}/actions/abc")->assertNotFound();
    }

    public function test_poll_expires_one_hour_after_finish(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0));
        $d = $this->makeDevice();
        $id = $this->start($d->id)->json('id');
        $this->travel(5)->minutes();
        $this->store()->finish($id, 'ok', 'fine');
        $this->assertSame('2026-12-04T10:05:00+08:00', Cache::get("device-action:{$id}")['finished_at']);

        $this->travel(59)->minutes();
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertOk();
        $this->travel(2)->minutes();
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertNotFound();
    }

    public function test_poll_other_devices_id_is_404(): void
    {
        $a = $this->makeDevice(['name' => 'a']);
        $b = $this->makeDevice(['name' => 'b']);
        $id = $this->start($a->id)->json('id');
        $this->getJson("/devices/{$b->id}/actions/{$id}")->assertNotFound();
    }

    public function test_stale_entry_boundary_and_recovery(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0));
        $d = $this->makeDevice();
        $id = $this->start($d->id)->json('id');

        $this->travelTo(now()->addMinutes(30));
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertJsonPath('status', 'running');

        $this->travelTo(now()->addSecond());
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertOk()
            ->assertExactJson(['status' => 'error', 'message' => 'Action timed out or was interrupted.']);
        $state = Cache::get("device-action:{$id}");
        $this->assertSame('error', $state['status']);
        $this->assertNotNull($state['finished_at']);
        $this->assertNull($this->store()->current($d->id));
        $this->start($d->id)->assertStatus(202);
    }

    public function test_stale_recovery_happens_on_start_attempt_too(): void
    {
        $d = $this->makeDevice();
        $this->start($d->id)->assertStatus(202);
        $this->travel(31)->minutes();
        // The lock TTL has expired as well; either path must end in a fresh 202.
        $this->start($d->id)->assertStatus(202);
    }

    public function test_poll_makes_no_writes_and_no_sql(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id)->json('id');
        \DB::enableQueryLog();
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertOk();
        // Only the route-model-binding lookup of the device.
        $this->assertCount(1, \DB::getQueryLog());
        $this->assertSame(0, FakeZkemClient::$connects);
    }

    // ---- child process (devices:run) -------------------------------------------------------

    public function test_child_releases_lock_and_records_ok(): void
    {
        $d = $this->makeDevice();
        $lock = DeviceSyncLock::for($d->id);
        $lock->get();
        $id = (string) Str::uuid();
        $this->store()->start($d->id, DeviceAction::Test, $id);

        $this->assertSame(0, $this->runChild($d->id, 'test', $id, $lock->owner()));

        $state = Cache::get("device-action:{$id}");
        $this->assertSame('ok', $state['status']);
        $this->assertSame('Connected. Serial: SN-123. Device time: 2026-12-04 08:00:00', $state['message']);
        $this->assertNotNull($state['finished_at']);
        $this->assertSame('SN-123', $d->fresh()->serial_number);
        $this->assertTrue(DeviceSyncLock::for($d->id)->get());
    }

    public function test_child_messages_per_action(): void
    {
        $d = $this->makeDevice();
        FakeZkemClient::$users = [['enroll_number' => '7', 'name' => 'Ann', 'card_number' => '', 'privilege' => 0, 'enabled' => true]];

        $cases = [
            ['sync-users', 'ok', 'Users synced: 1 on device.'],
            ['sync-time', 'ok', "Device clock set to this PC's time."],
            ['sync-logs', 'ok', 'Attendance synced: 0 new record(s).'],
        ];
        foreach ($cases as [$action, $status, $message]) {
            $id = (string) Str::uuid();
            $this->runChild($d->id, $action, $id);
            $this->assertSame(['status' => $status, 'message' => $message], array_intersect_key(Cache::get("device-action:{$id}"), array_flip(['status', 'message'])), $action);
        }
        $this->assertDatabaseHas('device_users', ['device_id' => $d->id, 'enroll_number' => '7']);
    }

    public function test_sync_time_refusal_is_error(): void
    {
        $d = $this->makeDevice();
        FakeZkemClient::$syncTimeResult = false;
        $id = (string) Str::uuid();
        $this->runChild($d->id, 'sync-time', $id);

        $state = Cache::get("device-action:{$id}");
        $this->assertSame('error', $state['status']);
        $this->assertSame('Device refused the time update.', $state['message']);
        $this->assertTrue(DeviceSyncLock::for($d->id)->get());
    }

    public function test_exception_gives_error_state_and_releases_lock(): void
    {
        $d = $this->makeDevice();
        FakeZkemClient::$connectError = 'Device 192.168.1.201:4370 is not reachable.';
        $lock = DeviceSyncLock::for($d->id);
        $lock->get();
        $id = (string) Str::uuid();
        $this->store()->start($d->id, DeviceAction::Test, $id);
        $this->runChild($d->id, 'test', $id, $lock->owner());

        $state = Cache::get("device-action:{$id}");
        $this->assertSame('error', $state['status']);
        $this->assertSame('Device 192.168.1.201:4370 is not reachable.', $state['message']);
        $this->assertNotNull($state['finished_at']);
        $this->assertTrue(DeviceSyncLock::for($d->id)->get());
    }

    public function test_sync_logs_records_on_device_and_inserts_with_dedupe(): void
    {
        $d = $this->makeDevice();
        FakeZkemClient::$rows = [['1', '2026-12-04 08:00:00'], ['1', '2026-12-04 08:00:00'], ['2', '2026-12-04 09:00:00']];
        $this->runChild($d->id, 'sync-logs', $id = (string) Str::uuid());

        $this->assertSame('Attendance synced: 2 new record(s).', Cache::get("device-action:{$id}")['message']);
        $fresh = $d->fresh();
        $this->assertTrue($fresh->last_sync_ok);
        $this->assertNotNull($fresh->last_synced_at);
        $this->assertNotNull($fresh->last_sync_attempt_at);
        $this->assertSame('2026-12-04 08:00:00', $d->logs()->orderBy('id')->first()->punched_at->toDateTimeString());
    }

    public function test_sync_logs_failure_without_throw_uses_last_sync_ok_and_shortened_message(): void
    {
        $d = $this->makeDevice();
        FakeZkemClient::$connectError = str_repeat('x', 400);
        $this->runChild($d->id, 'sync-logs', $id = (string) Str::uuid());

        $state = Cache::get("device-action:{$id}");
        $fresh = $d->fresh();
        $this->assertSame('error', $state['status']);
        $this->assertSame($fresh->last_sync_message, $state['message']);
        $this->assertLessThanOrEqual(240, mb_strlen($state['message']));
        $this->assertFalse($fresh->last_sync_ok);
        $this->assertNull($fresh->last_synced_at);
        $this->assertNotNull($fresh->last_sync_attempt_at);
    }

    public function test_device_deleted_before_child_runs(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id)->json('id');
        $owner = $this->spawner->spawned[0]['env'][DeviceActionLauncher::OWNER_ENV];
        $deviceId = $d->id;
        DeviceSyncLock::forceRelease($deviceId);
        $d->delete();
        $this->store()->start($deviceId, DeviceAction::SyncLogs, $id);

        $this->runChild($deviceId, 'sync-logs', $id, $owner);
        $this->assertSame('error', Cache::get("device-action:{$id}")['status']);
        $this->assertSame(0, FakeZkemClient::$connects);
    }

    public function test_command_rejects_bad_arguments_without_device_io(): void
    {
        $d = $this->makeDevice();
        $this->assertSame(1, $this->runChild($d->id, 'bogus', self::UUID));
        $this->assertSame(1, $this->runChild($d->id, 'auto-sync', self::UUID));
        $this->assertSame(1, $this->runChild($d->id, 'test', 'not-a-uuid'));
        $this->assertSame(1, Artisan::call('devices:run', ['device' => 'abc', 'action' => 'test', 'id' => self::UUID]));
        $this->assertSame(0, FakeZkemClient::$connects);
    }

    public function test_late_child_does_not_overwrite_timeout_but_side_effects_apply(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id, 'test')->json('id');
        $owner = $this->spawner->spawned[0]['env'][DeviceActionLauncher::OWNER_ENV];

        $this->travel(31)->minutes();
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertJsonPath('message', 'Action timed out or was interrupted.');
        $finishedAt = Cache::get("device-action:{$id}")['finished_at'];

        $this->runChild($d->id, 'test', $id, $owner);
        $state = Cache::get("device-action:{$id}");
        $this->assertSame('error', $state['status']);
        $this->assertSame('Action timed out or was interrupted.', $state['message']);
        $this->assertSame($finishedAt, $state['finished_at']);
        $this->assertSame('SN-123', $d->fresh()->serial_number);
    }

    public function test_late_child_with_failure_also_keeps_timeout(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id, 'sync-logs')->json('id');
        $owner = $this->spawner->spawned[0]['env'][DeviceActionLauncher::OWNER_ENV];
        $this->travel(31)->minutes();
        $this->getJson("/devices/{$d->id}/actions/{$id}");

        FakeZkemClient::$connectError = 'late failure';
        $this->runChild($d->id, 'sync-logs', $id, $owner);
        $this->assertSame('Action timed out or was interrupted.', Cache::get("device-action:{$id}")['message']);
        $this->assertFalse($d->fresh()->last_sync_ok);
    }

    public function test_late_child_does_not_release_a_foreign_lock(): void
    {
        $d = $this->makeDevice();
        $id = $this->start($d->id, 'test')->json('id');
        $ownerA = $this->spawner->spawned[0]['env'][DeviceActionLauncher::OWNER_ENV];

        $this->travel(31)->minutes();
        $this->getJson("/devices/{$d->id}/actions/{$id}"); // stale: lock force-released
        $lockB = DeviceSyncLock::for($d->id);
        $this->assertTrue($lockB->get());

        $this->runChild($d->id, 'test', $id, $ownerA);

        $this->start($d->id)->assertStatus(409);
        $this->assertTrue(DeviceSyncLock::for($d->id, $lockB->owner())->release());
        $this->assertFalse(DeviceSyncLock::for($d->id, $ownerA)->release());
    }

    public function test_lock_name_is_shared_helper(): void
    {
        $this->assertSame('device-sync:5', DeviceSyncLock::name(5));
        $this->assertSame(DeviceSyncLock::TTL_SECONDS, DeviceActionStore::STALE_AFTER_SECONDS);
    }
}
