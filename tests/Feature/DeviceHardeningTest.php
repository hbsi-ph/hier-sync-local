<?php

namespace Tests\Feature;

use App\Enums\DeviceAction;
use App\Models\AttendanceLog;
use App\Models\Setting;
use App\Services\DeviceSyncLock;
use App\Services\SdkEnvironment;
use Illuminate\Support\Facades\Cache;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\DeviceTestCase;
use Tests\Support\FakeSdkEnvironment;

/** Stale recovery, delete-while-busy and request-format edge cases (QA round 1 probes). */
class DeviceHardeningTest extends DeviceTestCase
{
    private const BUSY = 'This device is busy (a sync or action is running). Try again when it finishes.';

    public function test_stale_poll_does_not_release_a_newer_owners_lock(): void
    {
        $d = $this->makeDevice();
        $a = $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->assertStatus(202)->json('id');
        $this->travel(31)->minutes();
        // The lock TTL has expired: action B starts before anyone polls A.
        $b = $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->assertStatus(202)->json('id');
        $this->assertNotSame($a, $b);

        $this->getJson("/devices/{$d->id}/actions/{$a}")->assertJsonPath('status', 'error');

        $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->assertStatus(409)->assertJsonPath('id', $b);
    }

    public function test_stale_recovery_releases_the_stale_actions_own_lock(): void
    {
        // A lock that outlives the threshold (TTL 2 h): only the stale-recovery release can free it.
        $d = $this->makeDevice();
        $lock = Cache::lock(DeviceSyncLock::name($d->id), 7200);
        $this->assertTrue($lock->get());
        $this->store()->start($d->id, DeviceAction::SyncLogs, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', $lock->owner());

        $this->travel(31)->minutes();
        $this->assertNull($this->store()->current($d->id));

        $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->assertStatus(202);
    }

    public function test_stale_recovery_never_frees_a_lock_it_does_not_own(): void
    {
        // Auto-sync took the lock and has not written its entry yet; the old entry goes stale meanwhile.
        $d = $this->makeDevice();
        $this->store()->start($d->id, DeviceAction::SyncLogs, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'old-owner-token');
        $this->travel(31)->minutes();
        $other = Cache::lock(DeviceSyncLock::name($d->id), DeviceSyncLock::TTL_SECONDS);
        $this->assertTrue($other->get());

        $this->getJson("/devices/{$d->id}/actions/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee")->assertJsonPath('status', 'error');

        $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->assertStatus(409);
        $this->assertTrue(DeviceSyncLock::for($d->id, $other->owner())->release());
    }

    public function test_stale_check_has_whole_second_precision(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0, 0, 900000));
        $d = $this->makeDevice();
        $id = $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->json('id');

        // 29 min 59.6 s after the real start: still running.
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 30, 0, 500000));
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertJsonPath('status', 'running');

        // Past 30:00 by the stored whole-second start: timed out.
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 30, 1, 0));
        $this->getJson("/devices/{$d->id}/actions/{$id}")->assertJsonPath('status', 'error');
    }

    public function test_stale_auto_sync_entry_clears_running_action_on_the_page(): void
    {
        $this->travelTo(now()->setTimezone('Asia/Manila')->setDateTime(2026, 12, 4, 10, 0));
        $d = $this->makeDevice();
        $lock = DeviceSyncLock::for($d->id);
        $lock->get();
        $this->store()->start($d->id, DeviceAction::AutoSync, 'ffffffff-ffff-4fff-8fff-ffffffffffff', $lock->owner());

        $this->travel(30)->minutes();
        $this->assertSame('auto-sync', $this->get('/devices')->viewData('page')['props']['devices'][0]['running_action']['action']);
        $this->travel(1)->seconds();
        $this->assertNull($this->get('/devices')->viewData('page')['props']['devices'][0]['running_action']);
    }

    public function test_blocked_delete_keeps_logs_users_and_shows_exact_flash(): void
    {
        $d = $this->makeDevice();
        AttendanceLog::insert(['device_id' => $d->id, 'enroll_number' => '1', 'punched_at' => '2026-01-01 10:00:00', 'created_at' => now(), 'updated_at' => now()]);
        $d->users()->create(['enroll_number' => '1', 'name' => 'U']);
        DeviceSyncLock::for($d->id)->get();

        $this->from('/devices')->delete("/devices/{$d->id}", [], $this->inertia())
            ->assertStatus(303)->assertSessionHas('error', self::BUSY);

        $this->assertDatabaseHas('attendance_logs', ['device_id' => $d->id]);
        $this->assertDatabaseHas('device_users', ['device_id' => $d->id]);
        $this->get('/devices')->assertInertia(fn ($p) => $p->where('flash.error', self::BUSY)->where('flash.ok', null));
    }

    public function test_delete_clears_action_entries(): void
    {
        $d = $this->makeDevice();
        $id = $this->postJson("/devices/{$d->id}/actions", ['action' => 'test'])->json('id');
        $this->store()->finish($id, 'ok', 'x');
        DeviceSyncLock::forceRelease($d->id);

        $this->from('/devices')->delete("/devices/{$d->id}")->assertSessionHas('ok');

        $this->assertNull(Cache::get("device-action:{$id}"));
    }

    public function test_auto_sync_json_body_enabled_false_is_stored_as_zero(): void
    {
        Setting::put('auto_sync_enabled', '1');

        $this->withHeaders($this->inertia())->postJson('/auto-sync', ['enabled' => false, 'minutes' => 45])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('auto_sync_enabled'));

        $this->withHeaders($this->inertia())->postJson('/auto-sync', ['enabled' => true, 'minutes' => 45])->assertSessionHasNoErrors();
        $this->assertSame('1', Setting::get('auto_sync_enabled'));

        $this->withHeaders($this->inertia())->postJson('/auto-sync', ['enabled' => 'on', 'minutes' => 45])->assertStatus(422);
        $this->assertSame('1', Setting::get('auto_sync_enabled'));
    }

    public function test_inertia_invalid_post_is_302_and_errors_reach_the_next_page(): void
    {
        $this->from('/devices')->post('/devices', ['name' => '', 'ip' => 'x', 'port' => 1, 'machine_number' => 1], $this->inertia())
            ->assertStatus(302);

        // The follow-up page load carries the field errors as the shared `errors` prop.
        $errors = (array) $this->get('/devices')->viewData('page')['props']['errors'];
        $this->assertArrayHasKey('name', $errors);
    }

    public function test_put_ignores_mass_assigned_fields(): void
    {
        $d = $this->makeDevice();
        $this->put("/devices/{$d->id}", ['name' => 'N', 'ip' => '10.0.0.2', 'port' => 1, 'machine_number' => 2, 'serial_number' => 'EVIL', 'last_sync_ok' => 1, 'auto_sync' => 0]);

        $fresh = $d->fresh();
        $this->assertSame('N', $fresh->name);
        $this->assertSame([null, null, true], [$fresh->serial_number, $fresh->last_sync_ok, $fresh->auto_sync]);
    }

    public function test_old_utc_stored_value_is_shown_with_manila_offset(): void
    {
        $this->makeDevice(['last_synced_at' => '2026-12-04 00:00:00']);

        $this->assertSame('2026-12-04T00:00:00+08:00', $this->get('/devices')->viewData('page')['props']['devices'][0]['last_synced_at']);
    }

    public function test_users_and_attendance_pages_render_without_touching_the_real_sdk(): void
    {
        $this->app->instance(SdkEnvironment::class, new FakeSdkEnvironment('SDK problem (fake)'));

        $this->get('/users')->assertOk()->assertInertia(fn (Assert $page) => $page->component('Users/Index')->where('problem', 'SDK problem (fake)'));
        $this->get('/attendance')->assertOk()->assertInertia(fn (Assert $page) => $page->component('Attendance/Index')->where('logs.total', 0));
    }
}
