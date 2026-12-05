<?php

namespace Tests\Feature;

use App\Models\AttendanceLog;
use App\Models\Device;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;

class AttendancePageTest extends DeviceTestCase
{
    private function punch(Device $device, string $enroll, string $at, array $over = []): AttendanceLog
    {
        return AttendanceLog::create($over + [
            'device_id' => $device->id, 'enroll_number' => $enroll, 'punched_at' => $at, 'verify_mode' => 1, 'in_out_mode' => 0,
        ]);
    }

    /** The redirect target as path and query (the test client makes Location absolute; the app builds it relative). */
    private function relative(string $location): string
    {
        $parts = parse_url($location);

        return $parts['path'].(isset($parts['query']) ? '?'.$parts['query'] : '');
    }

    private function props(string $url = '/attendance'): array
    {
        return $this->get($url)->assertOk()->viewData('page')['props'];
    }

    public function test_renders_the_inertia_page_with_the_documented_props(): void
    {
        $device = $this->makeDevice(['name' => 'Front']);
        $device->users()->create(['enroll_number' => '7', 'name' => 'Ann']);
        $log = $this->punch($device, '7', '2026-12-05 14:03:09', ['verify_mode' => 15, 'in_out_mode' => 1]);

        $this->get('/attendance')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Attendance/Index')
            ->has('flash')
            ->has('appVersion')
            ->where('filters', ['device_id' => null, 'enroll' => null, 'from' => null, 'to' => null])
            ->where('logs.data.0', [
                'id' => $log->id, 'enroll_number' => '7', 'name' => 'Ann', 'punched_at' => '2026-12-05T14:03:09+08:00',
                'date_label' => '5 Dec 2026', 'time_label' => '14:03:09', 'in_out_mode' => 1, 'in_out_label' => 'Check out',
                'in_out_kind' => 'out', 'verify_label' => 'Face', 'device_id' => $device->id, 'device_name' => 'Front',
            ])
            ->where('logs.current_page', 1)
            ->where('logs.last_page', 1)
            ->where('logs.per_page', 50)
            ->where('logs.total', 1)
            ->where('logs.prev_url', null)
            ->where('logs.next_url', null)
            ->where('options.devices', [['id' => $device->id, 'name' => 'Front']])
            ->where('exportUrl', '/attendance/export'));
    }

    public function test_props_are_lazy_on_a_partial_reload(): void
    {
        $this->makeDevice();

        $json = $this->get('/attendance', $this->inertia([
            'X-Inertia-Partial-Component' => 'Attendance/Index', 'X-Inertia-Partial-Data' => 'exportUrl',
        ]))->assertOk()->json('props');

        $this->assertArrayHasKey('exportUrl', $json);
        $this->assertArrayNotHasKey('logs', $json);
        $this->assertArrayNotHasKey('options', $json);
    }

    public function test_labels_and_kinds_for_every_known_and_unknown_mode(): void
    {
        $d = $this->makeDevice();
        $modes = [0 => ['Check in', 'in'], 1 => ['Check out', 'out'], 2 => ['Break out', 'out'], 3 => ['Break in', 'in'], 4 => ['Overtime in', 'in'], 5 => ['Overtime out', 'out'], 7 => ['Mode 7', 'other'], 99 => ['Mode 99', 'other']];
        foreach (array_keys($modes) as $i => $mode) {
            $this->punch($d, 'm'.$mode, now()->subMinutes($i)->toDateTimeString(), ['in_out_mode' => $mode]);
        }
        $verify = [0 => 'Password', 1 => 'Fingerprint', 2 => 'Card', 3 => 'Password', 4 => 'Card', 5 => 'Fingerprint + Password', 6 => 'Fingerprint + Card', 7 => 'Password + Card', 8 => 'Fingerprint + Password + Card', 15 => 'Face', 99 => '99'];
        foreach (array_keys($verify) as $i => $mode) {
            $this->punch($d, 'v'.$mode, now()->subDay()->subMinutes($i)->toDateTimeString(), ['verify_mode' => $mode]);
        }

        $rows = collect($this->props()['logs']['data']);
        foreach ($modes as $mode => [$label, $kind]) {
            $row = $rows->firstWhere('enroll_number', 'm'.$mode);
            $this->assertSame([$label, $kind, $mode], [$row['in_out_label'], $row['in_out_kind'], $row['in_out_mode']], "mode {$mode}");
        }
        foreach ($verify as $mode => $label) {
            $this->assertSame($label, $rows->firstWhere('enroll_number', 'v'.$mode)['verify_label'], "verify {$mode}");
        }
    }

    public function test_names_are_keyed_by_device_and_enroll(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $c = $this->makeDevice(['name' => 'C']);
        $a->users()->create(['enroll_number' => '1', 'name' => 'Ann']);
        $b->users()->create(['enroll_number' => '1', 'name' => 'Bob']);
        $b->users()->create(['enroll_number' => '2', 'name' => 'Dev name', 'display_name' => 'Full display name']);
        $b->users()->create(['enroll_number' => '3', 'name' => '']);
        $b->users()->create(['enroll_number' => '4', 'name' => 'x', 'display_name' => '']);
        $b->users()->create(['enroll_number' => '5', 'name' => '   ']);
        $this->punch($a, '1', now()->subMinutes(1)->toDateTimeString());
        $this->punch($b, '1', now()->subMinutes(2)->toDateTimeString());
        $this->punch($c, '1', now()->subMinutes(3)->toDateTimeString());
        $this->punch($b, '2', now()->subMinutes(4)->toDateTimeString());
        $this->punch($b, '3', now()->subMinutes(5)->toDateTimeString());
        $this->punch($b, '4', now()->subMinutes(6)->toDateTimeString());
        $this->punch($b, '5', now()->subMinutes(7)->toDateTimeString());

        $names = array_column($this->props()['logs']['data'], 'name');

        $this->assertSame(['Ann', 'Bob', null, 'Full display name', null, 'x', null], $names);
    }

    public function test_orders_by_punched_at_then_id_descending_and_pages_by_fifty(): void
    {
        $d = $this->makeDevice();
        $at = now()->subDay()->toDateTimeString();
        $ids = [];
        foreach (range(1, 120) as $i) {
            $ids[] = $this->punch($d, "e{$i}", $at)->id;
        }

        $seen = [];
        foreach ([1 => 50, 2 => 50, 3 => 20] as $page => $count) {
            $logs = $this->props("/attendance?page={$page}")['logs'];
            $this->assertCount($count, $logs['data']);
            $this->assertSame(3, $logs['last_page']);
            $this->assertSame(120, $logs['total']);
            $seen = array_merge($seen, array_column($logs['data'], 'id'));
        }

        $this->assertSame(array_reverse($ids), $seen);
    }

    public function test_newest_punch_comes_first_across_devices(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $old = $this->punch($a, '1', now()->subDays(2)->toDateTimeString());
        $new = $this->punch($b, '1', now()->subDay()->toDateTimeString());

        $this->assertSame([$new->id, $old->id], array_column($this->props()['logs']['data'], 'id'));
    }

    public function test_prev_next_urls_are_relative_whitelisted_and_encoded(): void
    {
        $d = $this->makeDevice();
        foreach (range(1, 120) as $i) {
            $this->punch($d, 'a b', now()->subMinutes($i)->toDateTimeString());
        }

        $logs = $this->props("/attendance?page=2&device_id={$d->id}&enroll=a%20b&evil=1&from=2020-01-01&to=2099-01-01")['logs'];

        $this->assertSame("/attendance?device_id={$d->id}&enroll=a+b&from=2020-01-01&to=2099-01-01", $logs['prev_url']);
        $this->assertSame("/attendance?page=3&device_id={$d->id}&enroll=a+b&from=2020-01-01&to=2099-01-01", $logs['next_url']);
    }

    public function test_export_url_carries_valid_filters_only_and_no_page(): void
    {
        $d = $this->makeDevice();
        $this->punch($d, '1', now()->toDateTimeString());

        $url = $this->props("/attendance?device_id={$d->id}&enroll=%201%20&from=2026-01-01&to=2026-12-31&page=1&evil=x")['exportUrl'];

        $this->assertSame("/attendance/export?device_id={$d->id}&enroll=1&from=2026-01-01&to=2026-12-31", $url);
        $this->assertSame('/attendance/export', $this->props()['exportUrl']);
    }

    public function test_devices_are_ordered_by_name(): void
    {
        $z = $this->makeDevice(['name' => 'Zeta']);
        $a = $this->makeDevice(['name' => 'Alpha']);

        $this->assertSame([['id' => $a->id, 'name' => 'Alpha'], ['id' => $z->id, 'name' => 'Zeta']], $this->props()['options']['devices']);
    }

    public function test_the_page_uses_a_bounded_number_of_queries_and_never_loads_all_device_users(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        foreach (range(1, 120) as $i) {
            $a->users()->create(['enroll_number' => (string) $i, 'name' => "U{$i}"]);
            $this->punch($i % 2 ? $a : $b, (string) $i, now()->subMinutes($i)->toDateTimeString());
        }

        $queries = [];
        DB::listen(function ($q) use (&$queries) {
            $queries[] = $q->sql;
        });
        $this->get('/attendance?page=2')->assertOk();

        $this->assertLessThanOrEqual(5, count($queries), implode("\n", $queries));
        foreach ($queries as $sql) {
            if (str_contains($sql, 'device_users')) {
                $this->assertStringContainsString('left join "device_users" as "du"', $sql);
                $this->assertStringContainsString('"attendance_logs"', $sql);
            }
        }
    }

    public function test_device_filter(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->punch($a, '1', now()->subMinute()->toDateTimeString());
        $this->punch($b, '2', now()->subMinutes(2)->toDateTimeString());

        $logs = $this->props("/attendance?device_id={$b->id}")['logs'];

        $this->assertSame(1, $logs['total']);
        $this->assertSame('2', $logs['data'][0]['enroll_number']);
    }

    public function test_device_id_with_leading_zeros_is_normalised(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $this->punch($a, '1', now()->toDateTimeString());

        $this->get('/attendance?device_id='.str_pad((string) $a->id, 4, '0', STR_PAD_LEFT))
            ->assertOk()->assertInertia(fn (Assert $p) => $p->where('filters.device_id', (string) $a->id)->where('logs.total', 1));
    }

    public function test_enroll_filter_is_an_exact_match_and_zero_is_a_real_value(): void
    {
        $d = $this->makeDevice();
        foreach (['1', '10', '01', '0', '00'] as $i => $enroll) {
            $this->punch($d, $enroll, now()->subMinutes($i)->toDateTimeString());
        }

        foreach (['1', '10', '01', '0', '00'] as $enroll) {
            $logs = $this->props("/attendance?enroll={$enroll}")['logs'];
            $this->assertSame([$enroll], array_column($logs['data'], 'enroll_number'), "enroll {$enroll}");
        }
        $this->assertSame(0, $this->props('/attendance?enroll=2')['logs']['total']);
        $this->get('/attendance?enroll=0')->assertInertia(fn (Assert $p) => $p->where('filters.enroll', '0'));
    }

    public function test_enroll_is_trimmed_and_whitespace_only_is_absent(): void
    {
        $d = $this->makeDevice();
        $this->punch($d, '1', now()->subMinute()->toDateTimeString());
        $this->punch($d, '2', now()->subMinutes(2)->toDateTimeString());

        $this->assertSame(1, $this->props('/attendance?enroll=%201%20')['logs']['total']);
        $this->get('/attendance?enroll=%20%20')->assertOk()
            ->assertInertia(fn (Assert $p) => $p->where('filters.enroll', null)->where('logs.total', 2));
        $this->get('/attendance?enroll='.str_repeat('9', 24))->assertOk();
    }

    public function test_date_bounds_are_inclusive_of_both_days(): void
    {
        $d = $this->makeDevice();
        $times = ['2026-12-03 23:59:59', '2026-12-04 00:00:00', '2026-12-04 12:00:00', '2026-12-05 23:59:59', '2026-12-06 00:00:00'];
        foreach ($times as $i => $t) {
            $this->punch($d, (string) $i, $t);
        }

        $logs = $this->props('/attendance?from=2026-12-04&to=2026-12-05')['logs'];
        $this->assertSame(['3', '2', '1'], array_column($logs['data'], 'enroll_number'));
        $this->assertSame(4, $this->props('/attendance?from=2026-12-04')['logs']['total']);
        $this->assertSame(4, $this->props('/attendance?to=2026-12-05')['logs']['total']);
        $this->assertSame(1, $this->props('/attendance?from=2026-12-05&to=2026-12-05')['logs']['total']);
    }

    public function test_leap_day_is_valid_and_a_non_leap_day_is_not(): void
    {
        $this->get('/attendance?from=2028-02-29')->assertOk();
        $this->get('/attendance?from=2027-02-29')->assertRedirect('/attendance');
    }

    public function test_filters_combine_with_and(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->punch($a, '1', '2026-12-05 09:00:00');
        $this->punch($a, '2', '2026-12-05 09:00:00');
        $this->punch($b, '1', '2026-12-05 09:00:00');
        $this->punch($a, '1', '2026-11-05 09:00:00');

        $logs = $this->props("/attendance?device_id={$a->id}&enroll=1&from=2026-12-01&to=2026-12-31")['logs'];

        $this->assertSame(1, $logs['total']);
        $this->assertSame($a->id, $logs['data'][0]['device_id']);
    }

    public static function invalidFilters(): array
    {
        return [
            'device abc' => ['device_id=abc', ['device_id']],
            'device zero' => ['device_id=0', ['device_id']],
            'device negative' => ['device_id=-1', ['device_id']],
            'device decimal' => ['device_id=1.5', ['device_id']],
            'device unknown' => ['device_id=999', ['device_id']],
            'device huge' => ['device_id=99999999999999999999999', ['device_id']],
            'device array' => ['device_id[]=1', ['device_id']],
            'enroll array' => ['enroll[]=x', ['enroll']],
            'enroll nested array' => ['enroll[a][b]=x', ['enroll']],
            'enroll too long' => ['enroll=12345678901234567890123456', ['enroll']],
            'from garbage' => ['from=garbage', ['from']],
            'to month 13' => ['to=2026-13-45', ['to']],
            'to feb 30' => ['to=2026-02-30', ['to']],
            'from zero date' => ['from=0000-00-00', ['from']],
            'from year 5 digits' => ['from=99999-01-01', ['from']],
            'from short' => ['from=2026-1-5', ['from']],
            'from datetime' => ['from=2026-12-05%2010:00:00', ['from']],
            'from array' => ['from[]=x', ['from']],
            'to array' => ['to[]=x', ['to']],
            'reversed range' => ['from=2026-12-10&to=2026-12-01', ['to']],
            'sql text' => ['from=1%27%20OR%201=1--', ['from']],
        ];
    }

    #[DataProvider('invalidFilters')]
    public function test_invalid_filters_redirect_with_errors_on_page_and_export_and_never_loop(string $query, array $badKeys): void
    {
        $this->makeDevice();

        foreach (['/attendance', '/attendance/export'] as $path) {
            $response = $this->get("{$path}?{$query}");

            $response->assertStatus(302);
            $location = $this->relative($response->headers->get('Location'));
            $this->assertStringStartsWith('/attendance', $location);
            $response->assertSessionHasErrors($badKeys, null, 'filters');

            $this->get($location)->assertOk();
        }
    }

    public function test_junk_input_never_500s(): void
    {
        $this->makeDevice();
        $junk = [
            'from='.str_repeat('a', 10000), 'enroll='.str_repeat('a', 10000), 'device_id='.str_repeat('9', 10000),
            'unknown=1&x[]=2', 'from=&to=', 'to=', 'enroll=%00', 'from=2026-12-05%00', 'enroll=%27%3B%20DROP%20TABLE%20attendance_logs%3B--',
            'page=abc', 'page=0', 'page=-1', 'page=1.5', 'page[]=1', 'page=999', 'page='.str_repeat('9', 5000),
        ];

        foreach ($junk as $q) {
            foreach (['/attendance', '/attendance/export'] as $path) {
                $status = $this->get("{$path}?{$q}")->getStatusCode();
                $this->assertContains($status, [200, 302], "{$path}?".substr($q, 0, 40));
            }
        }
        $this->assertTrue(Schema::hasTable('attendance_logs'));
    }

    public function test_empty_from_and_to_are_treated_as_absent(): void
    {
        $this->makeDevice();

        $this->get('/attendance?from=&to=')->assertOk()
            ->assertInertia(fn (Assert $p) => $p->where('filters.from', null)->where('filters.to', null));
    }

    public function test_messages_are_the_friendly_ones(): void
    {
        $this->makeDevice();
        $msg = function (string $query, string $key) {
            $this->get("/attendance?{$query}")->assertSessionHasErrors($key, null, 'filters');

            return app('session.store')->get('errors')->getBag('filters')->first($key);
        };

        $date = 'Enter a valid date, for example 2026-12-05.';
        $this->assertSame($date, $msg('from=garbage', 'from'));
        $this->assertSame($date, $msg('to=2026-02-30', 'to'));
        $this->assertSame($date, $msg('from[]=x', 'from'));
        $this->assertSame($date, $msg('to[]=x', 'to'));
        $this->assertSame("The end date can't be before the start date.", $msg('from=2026-12-10&to=2026-12-01', 'to'));
        $this->assertSame('Choose a device from the list.', $msg('device_id=abc', 'device_id'));
        $this->assertSame('Choose a device from the list.', $msg('device_id=999', 'device_id'));
        $this->assertSame('Choose a device from the list.', $msg('device_id[]=1', 'device_id'));
        $this->assertSame('Enter up to 24 characters.', $msg('enroll='.str_repeat('1', 25), 'enroll'));
        $this->assertSame('Enter up to 24 characters.', $msg('enroll[]=x', 'enroll'));
    }

    public function test_redirect_keeps_valid_filters_drops_page_and_ignores_the_referer(): void
    {
        $d = $this->makeDevice();

        $this->get('/attendance?device_id=999&enroll=0&from=bad')->assertRedirect('/attendance?enroll=0');
        $this->from('/attendance?enroll=5')->get("/attendance?enroll=7&from=garbage&device_id={$d->id}&page=3")
            ->assertRedirect("/attendance?device_id={$d->id}&enroll=7");
        $this->get('/attendance?from=2026-12-10&to=2026-12-01&enroll=1')->assertRedirect('/attendance?enroll=1&from=2026-12-10');
        $this->from('/devices')->get('/attendance/export?from=garbage&enroll=2')->assertRedirect('/attendance?enroll=2');
        $this->get('/attendance?from=garbage')->assertRedirect('/attendance');
    }

    public function test_equal_dates_and_a_single_date_are_valid(): void
    {
        foreach (['from=2026-12-05&to=2026-12-05', 'from=2026-12-05', 'to=2026-12-05', 'from=%20'] as $q) {
            $this->get("/attendance?{$q}")->assertOk();
            $this->get("/attendance/export?{$q}")->assertOk();
        }
    }

    public function test_the_raw_bad_value_is_not_echoed(): void
    {
        $this->get('/attendance?enroll[]=zq9marker');
        $response = $this->get('/attendance');

        $response->assertInertia(fn (Assert $p) => $p->where('filters.enroll', null));
        $this->assertStringNotContainsString('zq9marker', $response->getContent());
    }

    public function test_errors_are_nested_under_the_filters_bag(): void
    {
        $this->get('/attendance?from=garbage');

        $this->get('/attendance')->assertInertia(fn (Assert $p) => $p
            ->where('errors.filters.from', 'Enter a valid date, for example 2026-12-05.'));
    }

    public function test_page_edge_cases_redirect_without_an_error(): void
    {
        $d = $this->makeDevice();
        foreach (range(1, 120) as $i) {
            $this->punch($d, "e{$i}", now()->subMinutes($i)->toDateTimeString());
        }

        foreach (['page=abc', 'page=0', 'page=-3', 'page[]=1', 'page=1.5'] as $bad) {
            $this->get("/attendance?enroll=e1&{$bad}")->assertRedirect('/attendance?enroll=e1')->assertSessionHasNoErrors();
        }
        $this->get("/attendance?device_id={$d->id}&page=999")->assertRedirect("/attendance?page=3&device_id={$d->id}");
        $this->get('/attendance?page='.str_repeat('9', 30))->assertRedirect('/attendance?page=3');
        $this->get('/attendance?enroll=nobody&page=5')->assertRedirect('/attendance?enroll=nobody');
        $this->get('/attendance?from=garbage&page=abc&enroll=e1')->assertRedirect('/attendance?enroll=e1');
        $this->get('/attendance?page=3')->assertOk();
    }

    public function test_page_and_export_only_read(): void
    {
        $d = $this->makeDevice();
        $this->punch($d, '1', now()->toDateTimeString());
        $count = fn () => [AttendanceLog::count(), Device::count(), DB::table('device_users')->count(), DB::table('sync_logs')->count(), DB::table('settings')->count()];
        $before = $count();

        $this->get('/attendance')->assertOk();
        $this->get('/attendance/export')->assertOk()->streamedContent();

        $this->assertSame($before, $count());
    }

    public function test_punched_at_has_an_index(): void
    {
        $this->assertTrue(Schema::hasIndex('attendance_logs', ['punched_at']));
    }

    public function test_the_index_migration_can_be_rolled_back_and_reapplied(): void
    {
        $migration = require database_path('migrations/2026_12_05_000002_add_punched_at_index_to_attendance_logs_table.php');

        $migration->down();
        $this->assertFalse(Schema::hasIndex('attendance_logs', ['punched_at']));
        $migration->up();
        $this->assertTrue(Schema::hasIndex('attendance_logs', ['punched_at']));
    }
}
