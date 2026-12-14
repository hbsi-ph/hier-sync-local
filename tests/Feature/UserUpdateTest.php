<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\DeviceUser;
use App\Models\SyncLog;
use App\Services\ZkemClient;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\DeviceTestCase;

/** PUT /users/{user}: validation, duplicate cards, the device write flow and its failure paths (fake device only). */
class UserUpdateTest extends DeviceTestCase
{
    private Device $device;

    private DeviceUser $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->device = $this->makeDevice(['name' => 'Door']);
        $this->user = DeviceUser::create([
            'device_id' => $this->device->id, 'enroll_number' => '7', 'name' => 'Test User', 'card_number' => '12345', 'enabled' => true,
        ]);
    }

    private function other(string $card, ?Device $device = null): DeviceUser
    {
        return DeviceUser::create([
            'device_id' => ($device ?? $this->device)->id, 'enroll_number' => (string) random_int(100, 999999), 'name' => 'Other', 'card_number' => $card, 'enabled' => true,
        ]);
    }

    /** Fake SDK bridge that records every write and can fail on connect or write. */
    private function fakeDevice(?string $connectError = null, ?string $writeError = null): object
    {
        $spy = new class extends ZkemClient
        {
            public array $calls = [];

            public int $connects = 0;

            public ?string $connectError = null;

            public ?string $writeError = null;

            public function __construct()
            {
                parent::__construct();
            }

            public function connect(string $ip, int $port = 4370): static
            {
                $this->connects++;
                if ($this->connectError !== null) {
                    throw new RuntimeException($this->connectError);
                }

                return $this;
            }

            public function setUser(string $enrollNumber, string $cardNumber, ?string $name = null, ?bool $enabled = null): array
            {
                $this->calls[] = [$enrollNumber, $cardNumber, $name, $enabled];
                if ($this->writeError !== null) {
                    throw new RuntimeException($this->writeError);
                }

                return ['enroll_number' => $enrollNumber, 'name' => $name ?? 'Test User', 'card_number' => $cardNumber, 'enabled' => $enabled ?? true];
            }
        };
        $spy->connectError = $connectError;
        $spy->writeError = $writeError;
        $this->app->bind(ZkemClient::class, fn () => $spy);

        return $spy;
    }

    private function save(array $data, ?DeviceUser $user = null): TestResponse
    {
        return $this->call('PUT', route('users.update', $user ?? $this->user), $data);
    }

    public function test_success_writes_the_device_and_mirrors_the_read_back(): void
    {
        $spy = $this->fakeDevice();

        $this->save(['name' => 'Jane Cruz', 'card_number' => '999', 'enabled' => '0'])->assertSessionHas('ok', 'Updated #7 on Door.');

        $this->assertSame([['7', '999', 'Jane Cruz', false]], $spy->calls);
        $fresh = $this->user->fresh();
        $this->assertSame(['Jane Cruz', '999', false, null], [$fresh->name, $fresh->card_number, $fresh->enabled, $fresh->display_name]);
        $this->assertSame(1, SyncLog::where('type', 'settings')->where('message', 'User #7 disabled on the device.')->where('device_id', $this->device->id)->count());
    }

    public function test_inertia_put_gets_a_303_back_and_a_plain_put_a_302(): void
    {
        $this->fakeDevice();

        $this->withHeaders($this->inertia(['Referer' => url('/users?q=jane')]))->put(route('users.update', $this->user), ['card_number' => '12345'])
            ->assertStatus(303)->assertRedirect('/users?q=jane');
        $this->save(['card_number' => '12345'])->assertStatus(302);
    }

    public function test_long_names_are_sent_as_the_first_24_characters_multibyte_safe(): void
    {
        $spy = $this->fakeDevice();
        $name = str_repeat('é', 30).'x';

        $this->save(['name' => $name])->assertSessionHas('ok');

        $this->assertSame(str_repeat('é', 24), $spy->calls[0][2]);
    }

    public function test_name_boundaries_and_trimming(): void
    {
        $spy = $this->fakeDevice();

        $this->save(['name' => str_repeat('a', 60)])->assertSessionHasNoErrors();
        $this->save(['name' => '  Jane  '])->assertSessionHas('ok');
        $this->save(['name' => '   '])->assertSessionHas('ok');
        $this->save([])->assertSessionHas('ok');

        $this->assertSame('Jane', $spy->calls[1][2]);
        $this->assertNull($spy->calls[2][2]);
        $this->assertNull($spy->calls[3][2]);
    }

    public function test_a_name_over_60_characters_is_a_friendly_field_error(): void
    {
        $spy = $this->fakeDevice();

        $this->save(['name' => str_repeat('a', 61)])->assertSessionHasErrors(['name' => 'Enter a name of up to 60 characters.'], null, 'user');
        $this->save(['name' => str_repeat('é', 61)])->assertSessionHasErrors('name', null, 'user');
        $this->save(['name' => ['x']])->assertSessionHasErrors(['name' => 'Enter a name of up to 60 characters.'], null, 'user');

        $this->assertSame([], $spy->calls);
        $this->assertSame(0, $spy->connects);
    }

    /** @return array<string, array{mixed}> */
    public static function invalidCards(): array
    {
        return [
            'letters' => ['abc'], 'space' => ['12 34'], 'eleven digits' => ['12345678901'], 'negative' => ['-1'],
            'decimal' => ['1.5'], 'exponent' => ['1e3'], 'array' => [['1']], 'float' => [1.5], 'plus' => ['+12'],
            'non latin digits' => ['١٢٣'],
        ];
    }

    #[DataProvider('invalidCards')]
    public function test_invalid_cards_are_rejected_before_the_device(mixed $card): void
    {
        $spy = $this->fakeDevice();

        $this->putJson(route('users.update', $this->user), ['card_number' => $card])->assertStatus(422);
        $this->save(['card_number' => $card])->assertSessionHasErrors(['card_number' => 'Enter 1 to 10 digits, or leave it empty to clear the card.'], null, 'user');

        $this->assertSame(0, $spy->connects);
        $this->assertSame('12345', $this->user->fresh()->card_number);
    }

    public function test_blank_or_absent_card_clears_it(): void
    {
        $spy = $this->fakeDevice();

        $this->save(['card_number' => ''])->assertSessionHas('ok');
        $this->save(['card_number' => null])->assertSessionHas('ok');
        $this->save([])->assertSessionHas('ok');

        $this->assertSame(['', '', ''], array_column($spy->calls, 1));
        $this->assertNull($this->user->fresh()->card_number);
    }

    public function test_a_json_integer_card_is_accepted(): void
    {
        $spy = $this->fakeDevice();

        $this->putJson(route('users.update', $this->user), ['card_number' => 54321])->assertRedirect();

        $this->assertSame('54321', $spy->calls[0][1]);
    }

    public function test_all_zero_card_clears_and_skips_the_duplicate_check(): void
    {
        $this->other('0');
        $spy = $this->fakeDevice();

        foreach (['0', '0000000000', 0] as $zero) {
            $this->save(['card_number' => $zero])->assertSessionHas('ok')->assertSessionHasNoErrors();
        }

        $this->assertSame(['', '', ''], array_column($spy->calls, 1));
        $this->assertNull($this->user->fresh()->card_number);
    }

    public function test_a_duplicate_card_is_only_a_field_error_with_no_device_call_or_log(): void
    {
        $this->other('555');
        $spy = $this->fakeDevice();

        $response = $this->save(['card_number' => '555', 'name' => 'New name']);

        $response->assertSessionHasErrors(['card_number' => 'Card 555 is already assigned to another user on this device.'], null, 'user');
        $response->assertSessionMissing('error');
        $response->assertSessionMissing('ok');
        $this->assertSame(0, $spy->connects);
        $this->assertSame([], $spy->calls);
        $this->assertSame(0, SyncLog::count());
        $this->assertSame(['Test User', '12345'], [$this->user->fresh()->name, $this->user->fresh()->card_number]);
    }

    public function test_duplicates_are_compared_numerically(): void
    {
        $this->other('7');
        $this->other('0042');
        $spy = $this->fakeDevice();

        foreach (['007', '0007', '42', '0000000007'] as $card) {
            $this->save(['card_number' => $card])->assertSessionHasErrors('card_number', null, 'user');
        }

        $this->assertSame(0, $spy->connects);
    }

    public function test_numbers_that_only_look_alike_are_not_duplicates(): void
    {
        $this->other('70');
        $spy = $this->fakeDevice();

        $this->save(['card_number' => '7'])->assertSessionHas('ok');

        $this->assertSame('7', $spy->calls[0][1]);
    }

    public function test_same_card_on_another_device_and_own_card_are_allowed(): void
    {
        $this->other('555', $this->makeDevice(['name' => 'Back']));
        $spy = $this->fakeDevice();

        $this->save(['card_number' => '555'])->assertSessionHas('ok');
        $this->save(['card_number' => '555'])->assertSessionHas('ok')->assertSessionHasNoErrors();

        $this->assertCount(2, $spy->calls);
    }

    public function test_enabled_absent_null_or_blank_leaves_the_state_alone(): void
    {
        $spy = $this->fakeDevice();

        $this->save(['card_number' => '12345'])->assertSessionHas('ok');
        $this->save(['card_number' => '12345', 'enabled' => ''])->assertSessionHas('ok');
        $this->putJson(route('users.update', $this->user), ['card_number' => '12345', 'enabled' => null])->assertRedirect();

        $this->assertSame([null, null, null], array_column($spy->calls, 3));
        $this->assertTrue($this->user->fresh()->enabled);
        $this->assertSame(0, SyncLog::count());
    }

    /** @return array<string, array{mixed, bool}> */
    public static function realBooleans(): array
    {
        return ['true' => [true, true], 'false' => [false, false], 'int 1' => [1, true], 'int 0' => [0, false], 'string 1' => ['1', true], 'string 0' => ['0', false]];
    }

    #[DataProvider('realBooleans')]
    public function test_only_a_real_boolean_changes_the_state(mixed $value, bool $expected): void
    {
        $spy = $this->fakeDevice();

        $this->putJson(route('users.update', $this->user), ['card_number' => '12345', 'enabled' => $value])->assertRedirect();

        $this->assertSame($expected, $spy->calls[0][3]);
        $this->assertSame($expected, $this->user->fresh()->enabled);
    }

    #[DataProvider('invalidEnabled')]
    public function test_other_enabled_values_are_errors(mixed $value): void
    {
        $spy = $this->fakeDevice();

        $this->putJson(route('users.update', $this->user), ['enabled' => $value])->assertStatus(422)->assertJsonValidationErrors('enabled');
        $this->save(['enabled' => $value])->assertSessionHasErrors('enabled', null, 'user');

        $this->assertSame(0, $spy->connects);
        $this->assertTrue($this->user->fresh()->enabled);
    }

    /** @return array<string, array{mixed}> */
    public static function invalidEnabled(): array
    {
        return ['maybe' => ['maybe'], 'on' => ['on'], 'array' => [['1']], 'two' => [2], 'yes' => ['yes']];
    }

    public function test_enabling_and_disabling_write_one_log_each_and_no_change_writes_none(): void
    {
        $this->fakeDevice();

        $this->save(['enabled' => '0']);
        $this->save(['enabled' => '0']);
        $this->save(['enabled' => '1']);

        $this->assertSame(
            ['User #7 disabled on the device.', 'User #7 enabled on the device.'],
            SyncLog::where('type', 'settings')->orderBy('id')->pluck('message')->all(),
        );
    }

    public function test_a_shorter_stored_name_keeps_the_full_name_here(): void
    {
        $spy = $this->fakeDevice();
        $spy = new class extends ZkemClient
        {
            public function __construct()
            {
                parent::__construct();
            }

            public function connect(string $ip, int $port = 4370): static
            {
                return $this;
            }

            public function setUser(string $enrollNumber, string $cardNumber, ?string $name = null, ?bool $enabled = null): array
            {
                return ['enroll_number' => $enrollNumber, 'name' => 'LACAMBRA', 'card_number' => $cardNumber, 'enabled' => true];
            }
        };
        $this->app->bind(ZkemClient::class, fn () => $spy);

        $this->save(['name' => 'LACAMBRA, jhon', 'card_number' => '12345'])
            ->assertSessionHas('ok', 'Updated #7. The device stores "LACAMBRA"; the full name is kept in this app.');

        $fresh = $this->user->fresh();
        $this->assertSame(['LACAMBRA', 'LACAMBRA, jhon'], [$fresh->name, $fresh->display_name]);
        $this->assertSame(1, SyncLog::where('message', "Device stores 'LACAMBRA' for #7; full name 'LACAMBRA, jhon' is kept in this app.")->count());
    }

    public function test_connect_failure_flashes_the_message_and_changes_nothing(): void
    {
        $spy = $this->fakeDevice('Device 127.0.0.1:4370 is not reachable (timed out).');

        $this->save(['name' => 'New', 'card_number' => '999', 'enabled' => '0'])
            ->assertStatus(302)
            ->assertSessionHas('error', 'Device 127.0.0.1:4370 is not reachable (timed out).')
            ->assertSessionMissing('ok');

        $this->assertSame([], $spy->calls);
        $this->assertSame(['Test User', '12345', true], [$this->user->fresh()->name, $this->user->fresh()->card_number, $this->user->fresh()->enabled]);
        $this->assertSame(0, SyncLog::count());
    }

    public function test_write_failure_flashes_the_message_and_changes_nothing(): void
    {
        $spy = $this->fakeDevice(null, 'The device refused the card.');

        $this->save(['card_number' => '999'])->assertSessionHas('error', 'The device refused the card.');

        $this->assertCount(1, $spy->calls);
        $this->assertSame('12345', $this->user->fresh()->card_number);
        $this->assertSame(0, SyncLog::count());
    }

    public function test_a_local_failure_after_the_device_write_says_so(): void
    {
        $spy = $this->fakeDevice();
        DeviceUser::updating(fn () => throw new RuntimeException('database is locked'));

        $this->save(['card_number' => '999'])
            ->assertStatus(302)
            ->assertSessionHas('error', 'Saved to the device, but this app could not update its copy. Pull users to refresh.')
            ->assertSessionMissing('ok');

        $this->assertCount(1, $spy->calls);
        $this->assertSame(0, SyncLog::count());
    }

    public function test_extra_fields_are_ignored(): void
    {
        $other = $this->makeDevice(['name' => 'Other']);
        $this->fakeDevice();

        $this->save(['card_number' => '999', 'device_id' => $other->id, 'enroll_number' => '99', 'privilege' => 14, 'display_name' => 'Evil', 'id' => 5000]);

        $fresh = $this->user->fresh();
        $this->assertSame([$this->device->id, '7', $this->user->id, null], [$fresh->device_id, $fresh->enroll_number, $fresh->id, $fresh->display_name]);
    }

    public function test_unknown_user_is_a_404(): void
    {
        $this->fakeDevice();

        $this->putJson('/users/99999', [])->assertNotFound();
        $this->putJson('/users/abc', [])->assertNotFound();
    }

    public function test_the_card_value_never_leaks_a_secret_and_flash_holds_no_credentials(): void
    {
        $this->fakeDevice('Cannot connect to 10.0.0.9:4370 (SDK error -2).');

        $response = $this->save(['card_number' => '999']);

        $this->assertStringNotContainsString('password', strtolower(json_encode(session('error'))));
        $response->assertSessionHas('error');
    }
}
