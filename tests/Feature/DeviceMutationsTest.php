<?php

namespace Tests\Feature;

use App\Enums\DeviceAction;
use App\Models\AttendanceLog;
use App\Models\Device;
use App\Models\Setting;
use App\Services\DeviceSyncLock;
use App\Services\SdkEnvironment;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;
use Tests\Support\FakeSdkEnvironment;

class DeviceMutationsTest extends DeviceTestCase
{
    private function valid(array $override = []): array
    {
        return $override + ['name' => 'Gate', 'ip' => '10.0.0.1', 'port' => 4370, 'machine_number' => 1];
    }

    public function test_store_valid_device(): void
    {
        $this->from('/devices')->post('/devices', $this->valid(['ip' => ' 192.168.1.5 ']))
            ->assertRedirect('/devices')->assertSessionHas('ok', 'Device added.');
        $this->assertDatabaseHas('devices', ['name' => 'Gate', 'ip' => '192.168.1.5', 'port' => 4370, 'machine_number' => 1]);
    }

    public function test_invalid_store_redirects_back_with_errors_and_old_input(): void
    {
        $this->from('/devices')->post('/devices', $this->valid(['ip' => 'abc def', 'name' => '']), $this->inertia())
            ->assertRedirect('/devices')->assertSessionHasErrors(['ip', 'name'])
            ->assertSessionHasInput('ip', 'abc def');
        $this->assertSame(0, Device::count());
    }

    public static function validIps(): array
    {
        return array_map(fn ($v) => [$v], ['192.168.1.201', '10.0.0.1', '255.255.255.255', 'device-01', 'zk.local', 'a.b-c.example']);
    }

    #[DataProvider('validIps')]
    public function test_ip_accepted(string $ip): void
    {
        $this->post('/devices', $this->valid(['ip' => $ip]))->assertSessionHasNoErrors();
        $this->assertSame(1, Device::count());
    }

    public static function invalidIps(): array
    {
        return array_map(fn ($v) => [$v], [
            'abc def', '', '192.168.1.1;calc', '"x"', '-host', 'host-', 'a..b', 'http://1.2.3.4', '1.2.3.4:4370',
            str_repeat('a', 101), str_repeat('a', 64).'.com', '::1', 'fe80::1',
            '192.168.1.300', '1.2.3', '1.2.3.4.5', '999.1.1.1',
        ]);
    }

    #[DataProvider('invalidIps')]
    public function test_ip_rejected(string $ip): void
    {
        $this->post('/devices', $this->valid(['ip' => $ip]))->assertSessionHasErrors('ip');
        $this->assertSame(0, Device::count());
    }

    public function test_name_limits(): void
    {
        $this->post('/devices', $this->valid(['name' => str_repeat('n', 100)]))->assertSessionHasNoErrors();
        $this->post('/devices', $this->valid(['name' => str_repeat('n', 101)]))->assertSessionHasErrors('name');
        $this->post('/devices', $this->valid(['name' => '']))->assertSessionHasErrors('name');
    }

    public function test_port_rules(): void
    {
        foreach ([0, 65536, -1, 'abc', '4370.5'] as $bad) {
            $this->post('/devices', $this->valid(['port' => $bad]))->assertSessionHasErrors('port');
        }
        foreach ([1, 65535, '4370'] as $good) {
            $this->post('/devices', $this->valid(['port' => $good]))->assertSessionHasNoErrors();
        }
    }

    public function test_machine_number_rules(): void
    {
        foreach ([0, -1, 'x'] as $bad) {
            $this->post('/devices', $this->valid(['machine_number' => $bad]))->assertSessionHasErrors('machine_number');
        }
        $this->post('/devices', $this->valid(['machine_number' => 1]))->assertSessionHasNoErrors();
    }

    public function test_mass_assignment_is_ignored(): void
    {
        $this->post('/devices', $this->valid(['serial_number' => 'EVIL', 'auto_sync' => 0, 'last_sync_ok' => 1, 'id' => 99]));
        $d = Device::first();
        $this->assertNull($d->serial_number);
        $this->assertTrue($d->auto_sync);
        $this->assertNull($d->last_sync_ok);
        $this->assertNotSame(99, $d->id);
    }

    public function test_update_valid_and_invalid(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);

        $this->from('/devices')->put("/devices/{$a->id}", $this->valid(['name' => 'A2']))
            ->assertRedirect('/devices')->assertSessionHas('ok', 'Device updated.');
        $this->assertSame('A2', $a->fresh()->name);
        $this->assertSame('B', $b->fresh()->name);

        $this->from('/devices')->put("/devices/{$a->id}", $this->valid(['ip' => 'bad host']), $this->inertia())
            ->assertRedirect('/devices')->assertSessionHasErrors('ip');
        $this->assertSame('10.0.0.1', $a->fresh()->ip);
    }

    public function test_update_and_delete_unknown_device_404(): void
    {
        $this->put('/devices/999', $this->valid())->assertNotFound();
        $this->delete('/devices/999')->assertNotFound();
    }

    public function test_delete_cascades_and_keeps_other_devices(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        foreach ([$a, $b] as $d) {
            AttendanceLog::insert(['device_id' => $d->id, 'enroll_number' => '1', 'punched_at' => '2026-01-01 10:00:00', 'created_at' => now(), 'updated_at' => now()]);
            $d->users()->create(['enroll_number' => '1', 'name' => 'U']);
        }

        $this->from('/devices')->delete("/devices/{$a->id}")
            ->assertSessionHas('ok', 'Device removed (local data deleted).');

        $this->assertDatabaseMissing('devices', ['id' => $a->id]);
        $this->assertDatabaseMissing('attendance_logs', ['device_id' => $a->id]);
        $this->assertDatabaseMissing('device_users', ['device_id' => $a->id]);
        $this->assertDatabaseHas('attendance_logs', ['device_id' => $b->id]);
        $this->assertDatabaseHas('device_users', ['device_id' => $b->id]);
        // The lock is not left held for the deleted id.
        $this->assertTrue(DeviceSyncLock::for($a->id)->get());
    }

    public function test_delete_while_locked_redirects_with_flash_error_and_keeps_data(): void
    {
        $a = $this->makeDevice();
        $a->users()->create(['enroll_number' => '1', 'name' => 'U']);
        $holder = DeviceSyncLock::for($a->id);
        $holder->get();
        $owner = $holder->owner();

        $this->from('/devices')->delete("/devices/{$a->id}", [], $this->inertia())
            ->assertRedirect('/devices')->assertSessionHas('error')->assertSessionMissing('ok');

        $this->assertDatabaseHas('devices', ['id' => $a->id]);
        $this->assertDatabaseHas('device_users', ['device_id' => $a->id]);
        $this->assertTrue(DeviceSyncLock::for($a->id, $owner)->release());
    }

    public function test_delete_while_auto_sync_holds_lock_is_blocked_too(): void
    {
        $a = $this->makeDevice();
        DeviceSyncLock::for($a->id)->get();
        $this->store()->start($a->id, DeviceAction::AutoSync, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');

        $this->from('/devices')->delete("/devices/{$a->id}")->assertSessionHas('error');
        $this->assertDatabaseHas('devices', ['id' => $a->id]);
    }

    public function test_toggle_auto_and_unknown_id(): void
    {
        $a = $this->makeDevice(['name' => 'Gate']);
        $this->from('/devices')->post("/devices/{$a->id}/toggle-auto")->assertSessionHas('ok', 'Auto sync disabled for Gate.');
        $this->assertFalse($a->fresh()->auto_sync);
        $this->post("/devices/{$a->id}/toggle-auto")->assertSessionHas('ok', 'Auto sync enabled for Gate.');
        $this->post('/devices/999/toggle-auto')->assertNotFound();
    }

    public function test_update_and_toggle_allowed_while_locked(): void
    {
        $a = $this->makeDevice();
        DeviceSyncLock::for($a->id)->get();
        $this->put("/devices/{$a->id}", $this->valid())->assertSessionHas('ok');
        $this->post("/devices/{$a->id}/toggle-auto")->assertSessionHas('ok');
    }

    public function test_auto_sync_enabled_values(): void
    {
        foreach ([[true, '1'], [false, '0'], [1, '1'], [0, '0'], ['1', '1'], ['0', '0']] as [$in, $stored]) {
            $this->post('/auto-sync', ['enabled' => $in, 'minutes' => 60], ['Accept' => 'application/json'])->assertSessionHasNoErrors();
            $this->assertSame($stored, Setting::get('auto_sync_enabled'), 'input '.json_encode($in));
        }
    }

    public function test_auto_sync_enabled_rejected_values_leave_settings_unchanged(): void
    {
        Setting::put('auto_sync_enabled', '1');
        foreach ([null, 'yes', 'true', 2, 'on'] as $bad) {
            $this->post('/auto-sync', ['enabled' => $bad, 'minutes' => 60])->assertSessionHasErrors('enabled', null, 'autoSync');
        }
        $this->post('/auto-sync', ['minutes' => 60])->assertSessionHasErrors('enabled', null, 'autoSync');
        $this->assertSame('1', Setting::get('auto_sync_enabled'));
    }

    public function test_auto_sync_minutes_rules_and_persistence(): void
    {
        foreach ([4, 1441, 'abc', null] as $bad) {
            $this->post('/auto-sync', ['enabled' => true, 'minutes' => $bad])->assertSessionHasErrors('minutes', null, 'autoSync');
        }
        $this->from('/devices')->post('/auto-sync', ['enabled' => true, 'minutes' => 5])->assertSessionHas('ok', 'Device auto-sync settings saved.');
        $this->post('/auto-sync', ['enabled' => false, 'minutes' => 1440])->assertSessionHasNoErrors();
        $this->assertSame('1440', Setting::get('auto_sync_minutes'));
        $this->assertSame('0', Setting::get('auto_sync_enabled'));
    }

    public function test_sdk_register_success_and_failure(): void
    {
        $this->from('/devices')->post('/sdk/register')->assertSessionHas('ok', 'ZKTeco SDK registered.');
        $this->app->instance(SdkEnvironment::class, new FakeSdkEnvironment(registerError: 'Registration was cancelled.'));
        $this->post('/sdk/register')->assertSessionHas('error', 'Registration was cancelled.');
    }

    public function test_old_routes_are_removed(): void
    {
        $a = $this->makeDevice();
        foreach (['sync-logs', 'sync-users', 'test', 'sync-time'] as $old) {
            $this->post("/devices/{$a->id}/{$old}")->assertStatus(404);
        }
    }

    public function test_status_probe(): void
    {
        $server = stream_socket_server('tcp://127.0.0.1:0');
        $port = (int) substr(strrchr(stream_socket_get_name($server, false), ':'), 1);
        $open = $this->makeDevice(['ip' => '127.0.0.1', 'port' => $port]);
        $this->getJson("/devices/{$open->id}/status")->assertExactJson(['connected' => true]);
        fclose($server);
        $this->getJson("/devices/{$open->id}/status")->assertExactJson(['connected' => false]);
        $this->getJson('/devices/999/status')->assertNotFound();
    }
}
