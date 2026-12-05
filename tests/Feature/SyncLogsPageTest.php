<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\Setting;
use App\Models\SyncLog;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;

class SyncLogsPageTest extends DeviceTestCase
{
    private function entry(array $over = []): SyncLog
    {
        return SyncLog::create($over + ['type' => 'push', 'level' => 'info', 'message' => 'm', 'created_at' => now()]);
    }

    private function props(string $url = '/sync-logs'): array
    {
        return $this->get($url)->assertOk()->viewData('page')['props'];
    }

    public function test_renders_the_inertia_page_with_the_documented_props(): void
    {
        $device = $this->makeDevice(['name' => 'Front', 'serial_number' => 'S1']);
        $log = $this->entry(['device_id' => $device->id, 'device_name' => 'Front', 'device_serial' => 'S1', 'records' => 3, 'duration_ms' => 120, 'message' => 'Sent 3 record(s).', 'created_at' => '2026-12-05 09:00:00']);

        $this->get('/sync-logs')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('SyncLogs/Index')
            ->has('flash')
            ->has('appVersion')
            ->where('retention', 30)
            ->where('filters', ['device_id' => null, 'type' => null, 'level' => null, 'from' => null, 'to' => null])
            ->where('logs.data.0', [
                'id' => $log->id, 'time' => '2026-12-05T09:00:00+08:00', 'type' => 'push', 'type_label' => 'Push to payroll',
                'level' => 'info', 'device_name' => 'Front', 'device_serial' => 'S1', 'records' => 3, 'duration_ms' => 120,
                'message' => 'Sent 3 record(s).',
            ])
            ->where('logs.current_page', 1)
            ->where('logs.last_page', 1)
            ->where('logs.per_page', 50)
            ->where('logs.total', 1)
            ->where('logs.prev_url', null)
            ->where('logs.next_url', null)
            ->has('options.devices', 1)
            ->has('stats'));

        $keys = array_keys($this->props());
        $this->assertNotContains('rejected', $keys);
        $this->assertNotContains('rejectedTotal', $keys);
    }

    public function test_options_lists_devices_by_name_types_and_levels(): void
    {
        $z = $this->makeDevice(['name' => 'Zeta']);
        $a = $this->makeDevice(['name' => 'Alpha']);

        $options = $this->props()['options'];

        $this->assertSame([['id' => $a->id, 'name' => 'Alpha'], ['id' => $z->id, 'name' => 'Zeta']], $options['devices']);
        $this->assertSame(
            collect(SyncLog::TYPES)->map(fn ($l, $v) => ['value' => $v, 'label' => $l])->values()->all(),
            $options['types'],
        );
        $this->assertSame(['success', 'error', 'warning', 'info'], array_column($options['levels'], 'value'));
        $this->assertSame(['Success', 'Error', 'Warning', 'Info'], array_column($options['levels'], 'label'));
    }

    public function test_orders_newest_first_and_pages_by_fifty(): void
    {
        foreach (range(1, 120) as $i) {
            $this->entry(['message' => "row {$i}"]);
        }

        $p1 = $this->props();
        $this->assertCount(50, $p1['logs']['data']);
        $this->assertSame('row 120', $p1['logs']['data'][0]['message']);
        $this->assertSame(3, $p1['logs']['last_page']);
        $this->assertSame(120, $p1['logs']['total']);
        $this->assertNull($p1['logs']['prev_url']);
        $this->assertSame('/sync-logs?page=2', $p1['logs']['next_url']);

        $p3 = $this->props('/sync-logs?page=3');
        $this->assertCount(20, $p3['logs']['data']);
        $this->assertSame('row 20', $p3['logs']['data'][0]['message']);
        $this->assertNull($p3['logs']['next_url']);
        $this->assertSame('/sync-logs?page=2', $p3['logs']['prev_url']);
    }

    public function test_each_filter_alone(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->entry(['message' => 'a-push-error', 'device_id' => $a->id, 'type' => 'push', 'level' => 'error', 'created_at' => '2026-12-01 10:00:00']);
        $this->entry(['message' => 'b-sync-ok', 'device_id' => $b->id, 'type' => 'device_sync', 'level' => 'success', 'created_at' => '2026-12-03 10:00:00']);
        $this->entry(['message' => 'none', 'type' => 'settings', 'level' => 'info', 'created_at' => '2026-12-05 10:00:00']);

        $msgs = fn (string $q) => array_column($this->props("/sync-logs{$q}")['logs']['data'], 'message');

        $this->assertSame(['a-push-error'], $msgs("?device_id={$a->id}"));
        $this->assertSame(['b-sync-ok'], $msgs('?type=device_sync'));
        $this->assertSame(['b-sync-ok'], $msgs('?level=success'));
        $this->assertSame(['none', 'b-sync-ok'], $msgs('?from=2026-12-02'));
        $this->assertSame(['b-sync-ok', 'a-push-error'], $msgs('?to=2026-12-03'));
        $this->assertSame(['b-sync-ok'], $msgs('?from=2026-12-03&to=2026-12-03'));
        $this->assertSame("{$a->id}", $this->props("/sync-logs?device_id={$a->id}")['filters']['device_id']);
        $this->assertSame('2026-12-02', $this->props('/sync-logs?from=2026-12-02')['filters']['from']);
    }

    public function test_filters_combine_with_and_semantics(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $this->entry(['message' => 'hit', 'device_id' => $a->id, 'type' => 'push', 'level' => 'error', 'created_at' => '2026-12-03 10:00:00']);
        $this->entry(['message' => 'wrong level', 'device_id' => $a->id, 'type' => 'push', 'level' => 'info', 'created_at' => '2026-12-03 10:00:00']);
        $this->entry(['message' => 'wrong day', 'device_id' => $a->id, 'type' => 'push', 'level' => 'error', 'created_at' => '2026-12-09 10:00:00']);

        $data = $this->props("/sync-logs?device_id={$a->id}&type=push&level=error&from=2026-12-01&to=2026-12-05")['logs']['data'];

        $this->assertSame(['hit'], array_column($data, 'message'));
    }

    public function test_date_boundaries_are_inclusive_in_the_app_timezone(): void
    {
        $this->entry(['message' => 'before', 'created_at' => '2026-12-02 23:59:59']);
        $this->entry(['message' => 'start', 'created_at' => '2026-12-03 00:00:00']);
        $this->entry(['message' => 'end', 'created_at' => '2026-12-03 23:59:59']);
        $this->entry(['message' => 'after', 'created_at' => '2026-12-04 00:00:00']);

        $data = $this->props('/sync-logs?from=2026-12-03&to=2026-12-03')['logs']['data'];

        $this->assertSame(['end', 'start'], array_column($data, 'message'));
    }

    public function test_pagination_urls_keep_the_filters_and_drop_unknown_params(): void
    {
        foreach (range(1, 120) as $i) {
            $this->entry(['level' => 'error']);
        }
        $this->entry(['level' => 'info']);

        $props = $this->props('/sync-logs?level=error&page=2&foo=bar&per_page=1000');

        $this->assertSame('/sync-logs?level=error', $props['logs']['prev_url']);
        $this->assertSame('/sync-logs?page=3&level=error', $props['logs']['next_url']);
        $this->assertCount(50, $props['logs']['data']);
        $this->assertSame(50, $props['logs']['per_page']);
        $this->assertSame(120, $props['logs']['total']);
    }

    public function test_stats_are_unfiltered_and_limited_to_24_hours(): void
    {
        $this->entry(['level' => 'error', 'created_at' => now()->subHours(2)]);
        $this->entry(['level' => 'error', 'created_at' => now()->subHours(30)]);
        $this->entry(['type' => 'push', 'level' => 'success', 'records' => 5, 'created_at' => now()->subHours(3)]);
        $this->entry(['type' => 'push', 'level' => 'success', 'records' => 7, 'created_at' => now()->subHours(1)]);
        $this->entry(['type' => 'push', 'level' => 'success', 'records' => 100, 'created_at' => now()->subHours(40)]);
        $this->entry(['type' => 'device_sync', 'level' => 'success', 'records' => 50, 'created_at' => now()]);

        $this->assertSame(['errors24h' => 1, 'pushed24h' => 12], $this->props('/sync-logs?level=info')['stats']);
    }

    public function test_a_log_of_a_deleted_device_keeps_its_stored_name_and_serial(): void
    {
        $d = $this->makeDevice(['name' => 'Gone', 'serial_number' => 'SX']);
        SyncLog::record('push', 'info', 'kept', $d);
        $d->delete();

        $row = $this->props()['logs']['data'][0];

        $this->assertSame(['Gone', 'SX'], [$row['device_name'], $row['device_serial']]);
    }

    public function test_html_in_a_message_is_json_encoded_in_the_page(): void
    {
        $this->entry(['message' => '<script>alert(1)</script>']);

        $html = $this->get('/sync-logs')->getContent();

        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
    }

    public function test_viewing_and_exporting_write_nothing(): void
    {
        $this->entry();
        $before = [SyncLog::count(), Setting::count()];

        $this->get('/sync-logs?level=error')->assertOk();
        $this->get('/sync-logs/export')->assertOk()->streamedContent();
        $this->get('/sync-logs?from=garbage');

        $this->assertSame($before, [SyncLog::count(), Setting::count()]);
    }

    /** @return array<string, array{0: string, 1: array<int, string>}> */
    public static function invalidFilters(): array
    {
        return [
            'from garbage' => ['from=garbage', ['from']],
            'to bad month' => ['to=2026-13-45', ['to']],
            'from feb 30' => ['from=2026-02-30', ['from']],
            'to number' => ['to=1', ['to']],
            'from array' => ['from[]=x', ['from']],
            'to array' => ['to[]=x', ['to']],
            'type array' => ['type[]=x', ['type']],
            'level array' => ['level[]=x', ['level']],
            'device array' => ['device_id[]=1', ['device_id']],
            'device abc' => ['device_id=abc', ['device_id']],
            'device zero' => ['device_id=0', ['device_id']],
            'device negative' => ['device_id=-1', ['device_id']],
            'device huge' => ['device_id=99999999999999999999', ['device_id']],
            'device float' => ['device_id=1.5', ['device_id']],
            'device missing' => ['device_id=99999', ['device_id']],
            'level x' => ['level=x', ['level']],
            'type x' => ['type=x', ['type']],
            'type proto' => ['type=__proto__', ['type']],
            'from zero date' => ['from=0000-00-00', ['from']],
            'from five digit year' => ['from=99999-01-01', ['from']],
            'from short parts' => ['from=2026-1-5', ['from']],
            'from datetime' => ['from=2026-12-05T10:00', ['from']],
            'from long' => ['from='.'aaaaaaaaaa', ['from']],
            'sql text' => ['type='."'%20OR%201=1--", ['type']],
        ];
    }

    #[DataProvider('invalidFilters')]
    public function test_invalid_filters_redirect_to_a_clean_url_with_errors_and_never_loop(string $query, array $badKeys): void
    {
        $this->makeDevice();

        foreach (['/sync-logs', '/sync-logs/export'] as $path) {
            $response = $this->get("{$path}?{$query}");

            $response->assertRedirect('/sync-logs');
            $response->assertSessionHasErrors($badKeys, null, 'filters');

            // The target is valid: no further redirect, no new error.
            $this->get('/sync-logs')->assertOk();
        }
    }

    public function test_invalid_filters_with_a_long_string_do_not_500(): void
    {
        $this->get('/sync-logs?from='.str_repeat('a', 10000))->assertRedirect('/sync-logs');
        $this->get('/sync-logs/export?type='.str_repeat('a', 10000))->assertRedirect('/sync-logs');
    }

    public function test_messages_are_the_friendly_ones(): void
    {
        $this->makeDevice();
        $msg = function (string $query, string $key) {
            $this->get("/sync-logs?{$query}")->assertSessionHasErrors($key, null, 'filters');

            return app('session.store')->get('errors')->getBag('filters')->first($key);
        };

        $date = 'Enter a valid date, for example 2026-12-05.';
        $this->assertSame($date, $msg('from=garbage', 'from'));
        $this->assertSame($date, $msg('to=2026-13-45', 'to'));
        $this->assertSame($date, $msg('from[]=x', 'from'));
        $this->assertSame($date, $msg('to=2026-02-30', 'to'));
        $this->assertSame("The end date can't be before the start date.", $msg('from=2026-12-10&to=2026-12-01', 'to'));
        $this->assertSame('Choose a device from the list.', $msg('device_id=abc', 'device_id'));
        $this->assertSame('Choose a device from the list.', $msg('device_id=999', 'device_id'));
        $this->assertSame('Choose a device from the list.', $msg('device_id[]=1', 'device_id'));
        $this->assertSame('Choose a type from the list.', $msg('type=x', 'type'));
        $this->assertSame('Choose a type from the list.', $msg('type[]=x', 'type'));
        $this->assertSame('Choose a level from the list.', $msg('level=x', 'level'));
        $this->assertSame('Choose a level from the list.', $msg('level[]=x', 'level'));
    }

    public function test_redirect_keeps_valid_filters_and_ignores_the_referer(): void
    {
        $d = $this->makeDevice();

        $this->from('/sync-logs?type=push')->get("/sync-logs?level=error&from=garbage&device_id={$d->id}&page=3")
            ->assertRedirect("/sync-logs?device_id={$d->id}&level=error");

        $this->get('/sync-logs?device_id=999&type=push&from=garbage&to=2026-12-01')
            ->assertRedirect('/sync-logs?type=push&to=2026-12-01')
            ->assertSessionHasErrors(['device_id', 'from'], null, 'filters');
        $this->assertFalse(app('session.store')->get('errors')->getBag('filters')->has('type'));

        $this->get('/sync-logs?from=2026-12-10&to=2026-12-01&level=info')
            ->assertRedirect('/sync-logs?level=info&from=2026-12-10');

        $this->from('/devices')->get('/sync-logs/export?from=garbage&level=error')->assertRedirect('/sync-logs?level=error');
        $this->get('/sync-logs?from=garbage')->assertRedirect('/sync-logs');
    }

    public function test_the_raw_bad_value_is_not_echoed_in_the_props(): void
    {
        $this->get('/sync-logs?from=<script>garbage');
        $response = $this->get('/sync-logs');

        $response->assertInertia(fn (Assert $page) => $page->where('filters.from', null));
        $this->assertStringNotContainsString('garbage', $response->getContent());
    }

    public function test_errors_are_always_nested_under_the_filters_bag(): void
    {
        $this->get('/sync-logs?from=garbage');
        $this->get('/sync-logs')->assertInertia(fn (Assert $page) => $page
            ->where('errors.filters.from', 'Enter a valid date, for example 2026-12-05.'));

        // The server nests the named bag even for a client that sends X-Inertia-Error-Bag; the Inertia client
        // flattens it itself when the visit names the bag.
        $this->get('/sync-logs?to=garbage', $this->inertia(['X-Inertia-Error-Bag' => 'filters']));
        $this->get('/sync-logs', $this->inertia(['X-Inertia-Error-Bag' => 'filters']))
            ->assertJsonPath('props.errors.filters.to', 'Enter a valid date, for example 2026-12-05.');
    }

    public function test_dates_accept_valid_edges_and_a_single_date(): void
    {
        foreach (['from=2026-02-28', 'from=2028-02-29', 'to=2028-02-29', 'from=2026-12-05&to=2026-12-05', 'from=%20'] as $q) {
            $this->get("/sync-logs?{$q}")->assertOk();
            $this->get("/sync-logs/export?{$q}")->assertOk();
        }
    }

    public function test_page_edge_cases_redirect_without_an_error(): void
    {
        foreach (range(1, 120) as $i) {
            $this->entry(['level' => 'error']);
        }

        foreach (['page=abc', 'page=0', 'page=-3', 'page[]=1', 'page=1.5'] as $bad) {
            $this->get("/sync-logs?level=error&{$bad}")->assertRedirect('/sync-logs?level=error')->assertSessionHasNoErrors();
        }
        $this->get('/sync-logs?level=error&page=999')->assertRedirect('/sync-logs?page=3&level=error')->assertSessionHasNoErrors();
        $this->get('/sync-logs?page=99999999999999999999')->assertRedirect('/sync-logs?page=3');
        $this->get('/sync-logs?level=error&page=3')->assertOk();
        $this->get('/sync-logs?level=error&page=1')->assertOk();
    }

    public function test_page_past_the_end_with_no_rows_goes_to_page_one(): void
    {
        $this->get('/sync-logs?page=999')->assertRedirect('/sync-logs');
        $this->get('/sync-logs')->assertOk()->assertInertia(fn (Assert $page) => $page->where('logs.total', 0)->where('logs.last_page', 1));
    }

    public function test_invalid_filter_and_junk_page_together_drop_both_in_one_hop(): void
    {
        $this->get('/sync-logs?from=garbage&page=abc&level=error')->assertRedirect('/sync-logs?level=error');
    }

    public function test_export_has_the_header_and_respects_filters_and_ignores_page(): void
    {
        $d = $this->makeDevice(['name' => 'Front', 'serial_number' => 'S1']);
        foreach (range(1, 60) as $i) {
            $this->entry(['message' => "push {$i}", 'device_id' => $d->id, 'device_name' => 'Front', 'device_serial' => 'S1', 'records' => $i, 'duration_ms' => null]);
        }
        $this->entry(['type' => 'settings', 'message' => 'settings row']);

        $response = $this->get('/sync-logs/export?type=push&page=2');
        $response->assertOk();
        $this->assertStringStartsWith('text/csv', $response->headers->get('Content-Type'));
        $this->assertMatchesRegularExpression('/^attachment; filename=sync-logs-\d{8}-\d{6}\.csv$/', $response->headers->get('Content-Disposition'));

        $csv = $response->streamedContent();
        $this->assertStringStartsWith('Time,Type,Level,Device,Serial,Records,"Duration ms",Message'."\n", $csv);
        $rows = array_map(fn ($l) => str_getcsv($l, ',', '"', ''), array_filter(explode("\n", $csv)));
        $this->assertSame(['Time', 'Type', 'Level', 'Device', 'Serial', 'Records', 'Duration ms', 'Message'], $rows[0]);
        $this->assertCount(61, $rows);
        $this->assertStringNotContainsString('settings row', $csv);

        $this->get('/sync-logs/export?page=abc')->assertOk();
    }

    public function test_export_neutralises_formula_cells_but_not_numbers_or_inner_equals(): void
    {
        foreach (['=1+1', '+1', '-1', '@SUM(A1)', "\tx", "\rx"] as $i => $bad) {
            $this->entry(['message' => $bad, 'device_name' => $bad, 'device_serial' => $bad, 'records' => 5, 'duration_ms' => 12]);
        }
        $this->entry(['message' => 'a=b, "quoted"'."\n".'second line', 'device_name' => 'x=y']);

        $csv = $this->get('/sync-logs/export')->streamedContent();

        $this->assertStringStartsWith('Time,', $csv);
        $this->assertStringNotContainsString('Deprecated', $csv);
        $stream = fopen('php://memory', 'w+');
        fwrite($stream, $csv);
        rewind($stream);
        $rows = [];
        while (($row = fgetcsv($stream, null, ',', '"', '')) !== false) {
            $rows[] = $row;
        }
        array_shift($rows);

        $this->assertCount(7, $rows);
        $messages = array_column($rows, 7);
        $this->assertContains("'=1+1", $messages);
        $this->assertContains("'+1", $messages);
        $this->assertContains("'-1", $messages);
        $this->assertContains("'@SUM(A1)", $messages);
        $this->assertContains("'\tx", $messages);
        $this->assertContains("'\rx", $messages);
        $this->assertContains('a=b, "quoted"'."\n".'second line', $messages);
        $this->assertContains("'=1+1", array_column($rows, 3));
        $this->assertContains("'=1+1", array_column($rows, 4));
        $this->assertContains('x=y', array_column($rows, 3));
        $this->assertSame('5', $rows[1][5]);
        $this->assertSame('12', $rows[1][6]);
        $this->assertStringNotContainsString("''", implode('', $messages));
    }

    public function test_export_neutralises_formulas_after_leading_whitespace_and_newlines(): void
    {
        foreach (['  =1+1', "\t=1", "\u{00A0}=1", "\nx", '  @SUM(A1)'] as $bad) {
            $this->entry(['message' => $bad, 'device_name' => $bad]);
        }
        $this->entry(['message' => ' hello', 'device_name' => 'x@y']);

        $csv = $this->get('/sync-logs/export')->streamedContent();

        $stream = fopen('php://memory', 'w+');
        fwrite($stream, $csv);
        rewind($stream);
        $rows = [];
        while (($row = fgetcsv($stream, null, ',', '"', '')) !== false) {
            $rows[] = $row;
        }
        array_shift($rows);
        $messages = array_column($rows, 7);

        foreach (['  =1+1', "\t=1", "\u{00A0}=1", "\nx", '  @SUM(A1)'] as $bad) {
            $this->assertContains("'".$bad, $messages);
        }
        $this->assertContains(' hello', $messages);
        $this->assertContains('x@y', array_column($rows, 3));
        $this->assertStringStartsWith('Time,Type,Level,Device,Serial,Records,"Duration ms",Message'."\n", $csv);
    }

    public function test_export_blank_numeric_cells_and_multibyte_text(): void
    {
        $this->entry(['message' => '打刻を送信しました', 'device_name' => '玄関', 'records' => null, 'duration_ms' => null]);

        $csv = $this->get('/sync-logs/export')->streamedContent();

        $this->assertStringNotContainsString("\xEF\xBB\xBF", $csv);
        $row = str_getcsv(explode("\n", trim($csv))[1], ',', '"', '');
        $this->assertSame(['玄関', '', '', '', '打刻を送信しました'], [$row[3], $row[4], $row[5], $row[6], $row[7]]);
    }

    public function test_export_streams_five_thousand_rows(): void
    {
        $now = now()->toDateTimeString();
        foreach (array_chunk(range(1, 5000), 500) as $chunk) {
            SyncLog::insert(array_map(fn ($i) => ['type' => 'push', 'level' => 'info', 'message' => "m{$i}", 'created_at' => $now], $chunk));
        }

        $csv = $this->get('/sync-logs/export')->streamedContent();

        $this->assertSame(5001, substr_count($csv, "\n"));
    }

    public function test_the_time_is_iso_8601_in_the_app_timezone(): void
    {
        Carbon::setTestNow('2026-12-05 14:03:09');
        $this->entry(['created_at' => now()]);

        $this->assertSame('2026-12-05T14:03:09+08:00', $this->props()['logs']['data'][0]['time']);
        Carbon::setTestNow();
    }

    public function test_devices_with_names_only_are_listed(): void
    {
        $this->assertInstanceOf(Device::class, $this->makeDevice(['name' => 'Only name']));
        $this->assertSame('Only name', $this->props()['options']['devices'][0]['name']);
    }
}
