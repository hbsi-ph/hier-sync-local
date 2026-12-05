<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Services\DeviceSyncLock;
use App\Services\LogSyncer;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Tests\DeviceTestCase;
use Tests\Support\FakeZkemClient;

class AutoSyncCommandTest extends DeviceTestCase
{
    public array $seen = [];

    /** @return list<array> all auto-sync entries found in the cache for the given devices */
    private function entry(int $deviceId): ?array
    {
        $id = Cache::get("device-action-current:{$deviceId}");

        return $id ? Cache::get("device-action:{$id}") : null;
    }

    public function test_skips_locked_device_without_touching_attempt_time_and_syncs_others(): void
    {
        $locked = $this->makeDevice(['name' => 'locked']);
        $free = $this->makeDevice(['name' => 'free']);
        $notDue = $this->makeDevice(['name' => 'recent', 'last_sync_attempt_at' => now()->subMinutes(5)]);
        $holder = DeviceSyncLock::for($locked->id);
        $holder->get();

        Artisan::call('devices:auto-sync');

        $this->assertNull($locked->fresh()->last_sync_attempt_at);
        $this->assertNotNull($free->fresh()->last_sync_attempt_at);
        $this->assertNull($this->entry($locked->id));
        $this->assertNull($this->entry($notDue->id));
        $this->assertTrue(DeviceSyncLock::for($locked->id, $holder->owner())->release());

        // Next run (lock free) syncs it.
        Artisan::call('devices:auto-sync');
        $this->assertNotNull($locked->fresh()->last_sync_attempt_at);
    }

    public function test_force_respects_device_lock(): void
    {
        $d = $this->makeDevice();
        DeviceSyncLock::for($d->id)->get();
        Artisan::call('devices:auto-sync', ['--force' => true]);
        $this->assertNull($d->fresh()->last_sync_attempt_at);
    }

    public function test_global_lock_makes_run_exit_immediately(): void
    {
        $d = $this->makeDevice();
        Cache::lock('devices-auto-sync', 600)->get();
        Artisan::call('devices:auto-sync', ['--force' => true]);
        $this->assertNull($d->fresh()->last_sync_attempt_at);
    }

    public function test_writes_auto_sync_action_entry_per_synced_device(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0));
        $ok = $this->makeDevice(['name' => 'a-ok']);
        FakeZkemClient::$rows = [['1', '2026-12-04 08:00:00']];

        Artisan::call('devices:auto-sync', ['--force' => true]);

        $state = $this->entry($ok->id);
        $this->assertSame(['device_id' => $ok->id, 'action' => 'auto-sync', 'status' => 'ok',
            'message' => 'Attendance synced: 1 new record(s).', 'started_at' => '2026-12-04T10:00:00+08:00',
            'finished_at' => '2026-12-04T10:00:00+08:00'], $state);
        $this->assertTrue(DeviceSyncLock::for($ok->id)->get());

        $this->travel(59)->minutes();
        $this->assertNotNull($this->entry($ok->id));
    }

    public function test_failure_without_exception_is_error_with_shortened_message(): void
    {
        $bad = $this->makeDevice();
        FakeZkemClient::$connectError = str_repeat('y', 500);
        Artisan::call('devices:auto-sync', ['--force' => true]);

        $state = $this->entry($bad->id);
        $this->assertSame('error', $state['status']);
        $this->assertSame($bad->fresh()->last_sync_message, $state['message']);
        $this->assertLessThanOrEqual(240, mb_strlen($state['message']));
    }

    public function test_exception_ends_entry_as_error_releases_lock_and_continues(): void
    {
        $a = $this->makeDevice(['name' => 'a']);
        $b = $this->makeDevice(['name' => 'b']);
        $this->app->bind(LogSyncer::class, fn () => new class extends LogSyncer
        {
            public function syncAndRecord(Device $device, bool $quietRepeats = false): string
            {
                if ($device->name === 'a') {
                    throw new \RuntimeException('syncer exploded');
                }

                return parent::syncAndRecord($device, $quietRepeats);
            }
        });

        Artisan::call('devices:auto-sync', ['--force' => true]);

        $this->assertSame(['error', 'syncer exploded'], [$this->entry($a->id)['status'], $this->entry($a->id)['message']]);
        $this->assertTrue(DeviceSyncLock::for($a->id)->get());
        $this->assertSame('ok', $this->entry($b->id)['status']);
    }

    public function test_running_auto_sync_is_visible_and_returns_409(): void
    {
        $d = $this->makeDevice();
        $this->app->bind(LogSyncer::class, fn () => new class($this) extends LogSyncer
        {
            public function __construct(private $test) {}

            public function syncAndRecord(Device $device, bool $quietRepeats = false): string
            {
                $this->test->seen['page'] = $this->test->get('/devices')->viewData('page')['props']['devices'][0]['running_action'];
                $this->test->seen['start'] = $this->test->postJson("/devices/{$device->id}/actions", ['action' => 'test'])->getStatusCode();

                return '0 new record(s)';
            }
        });

        Artisan::call('devices:auto-sync', ['--force' => true]);

        $this->assertSame('auto-sync', $this->seen['page']['action']);
        $this->assertSame(409, $this->seen['start']);
        $this->assertNull($this->store()->current($d->id));
    }

    public function test_manual_pull_delays_auto_sync(): void
    {
        $d = $this->makeDevice();
        $this->postJson("/devices/{$d->id}/actions", ['action' => 'sync-logs']);
        $id = $this->spawner->spawned ? Cache::get("device-action-current:{$d->id}") : null;
        $owner = $this->spawner->spawned[0]['env']['DEVICE_ACTION_LOCK_OWNER'];
        putenv("DEVICE_ACTION_LOCK_OWNER={$owner}");
        Artisan::call('devices:run', ['device' => $d->id, 'action' => 'sync-logs', 'id' => $id]);
        putenv('DEVICE_ACTION_LOCK_OWNER');
        $attempt = $d->fresh()->last_sync_attempt_at;

        $this->travel(5)->minutes();
        FakeZkemClient::$connects = 0;
        Artisan::call('devices:auto-sync');
        $this->assertSame(0, FakeZkemClient::$connects);
        $this->assertTrue($attempt->equalTo($d->fresh()->last_sync_attempt_at));
    }
}
