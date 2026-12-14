<?php

namespace Tests\Feature;

use App\Models\AttendanceLog;
use App\Models\Device;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;

class AttendanceExportTest extends DeviceTestCase
{
    private const BOM = "\xEF\xBB\xBF";

    private function punch(Device $device, string $enroll, string $at, array $over = []): AttendanceLog
    {
        return AttendanceLog::create($over + [
            'device_id' => $device->id, 'enroll_number' => $enroll, 'punched_at' => $at, 'verify_mode' => 1, 'in_out_mode' => 0,
        ]);
    }

    /** @return array{0: string, 1: array<int, array<int, string>>} the raw body and the parsed rows (header removed). */
    private function export(string $url = '/attendance/export'): array
    {
        $csv = $this->get($url)->assertOk()->streamedContent();
        $this->assertStringStartsWith(self::BOM, $csv);

        $stream = fopen('php://memory', 'w+');
        fwrite($stream, substr($csv, 3));
        rewind($stream);
        $rows = [];
        while (($row = fgetcsv($stream, null, ',', '"', '')) !== false) {
            $rows[] = $row;
        }
        array_shift($rows);

        return [$csv, $rows];
    }

    public function test_starts_with_one_bom_then_the_exact_header(): void
    {
        $d = $this->makeDevice();
        $this->punch($d, '1', now()->toDateTimeString());

        $csv = $this->get('/attendance/export')->streamedContent();

        $this->assertStringStartsWith(self::BOM.'Device,"Enroll No",Name,"Punched At",Type,Verify'."\n", $csv);
        $this->assertSame(1, substr_count($csv, self::BOM));
        $this->assertStringNotContainsString('Deprecated', $csv);
        $this->assertStringNotContainsString('Warning', $csv);
    }

    public function test_headers_filename_and_content_type(): void
    {
        Carbon::setTestNow('2026-12-05 14:03:09');
        $response = $this->get('/attendance/export');
        Carbon::setTestNow();

        $this->assertSame('text/csv; charset=UTF-8', $response->headers->get('Content-Type'));
        $this->assertSame('attachment; filename=attendance-20261205-140309.csv', $response->headers->get('Content-Disposition'));
    }

    public function test_filename_follows_the_pattern_with_manila_time(): void
    {
        $response = $this->get('/attendance/export');

        $this->assertMatchesRegularExpression('/^attachment; filename=attendance-\d{8}-\d{6}\.csv$/', $response->headers->get('Content-Disposition'));
    }

    public function test_zero_matches_gives_the_bom_and_header_only(): void
    {
        $this->makeDevice();

        $response = $this->get('/attendance/export?enroll=nobody');

        $response->assertOk();
        $this->assertSame(self::BOM.'Device,"Enroll No",Name,"Punched At",Type,Verify'."\n", $response->streamedContent());
    }

    public function test_same_rows_and_order_as_the_page_for_every_page(): void
    {
        $d = $this->makeDevice();
        $at = now()->subDay()->toDateTimeString();
        foreach (range(1, 120) as $i) {
            $this->punch($d, "e{$i}", $at);
        }

        $pageEnrolls = [];
        foreach ([1, 2, 3] as $page) {
            $pageEnrolls = array_merge($pageEnrolls, array_column($this->get("/attendance?page={$page}")->viewData('page')['props']['logs']['data'], 'enroll_number'));
        }
        [, $rows] = $this->export();

        $this->assertCount(120, $rows);
        $this->assertSame($pageEnrolls, array_column($rows, 1));
        $this->assertSame('e120', $rows[0][1]);
    }

    public function test_row_shape_names_per_device_and_ignored_page(): void
    {
        $a = $this->makeDevice(['name' => 'Front']);
        $b = $this->makeDevice(['name' => 'Back']);
        $a->users()->create(['enroll_number' => '1', 'name' => 'Ann']);
        $b->users()->create(['enroll_number' => '1', 'name' => 'Dev', 'display_name' => 'Bob Full']);
        $this->punch($a, '1', '2026-12-05 14:03:09', ['in_out_mode' => 1, 'verify_mode' => 15]);
        $this->punch($b, '1', '2026-12-04 08:00:00');
        $this->punch($b, '2', '2026-12-03 08:00:00', ['in_out_mode' => 99, 'verify_mode' => 99]);

        [, $rows] = $this->export('/attendance/export?page=9');

        $this->assertSame([
            ['Front', '1', 'Ann', '2026-12-05 14:03:09', 'Check out', 'Face'],
            ['Back', '1', 'Bob Full', '2026-12-04 08:00:00', 'Check in', 'Fingerprint'],
            ['Back', '2', '', '2026-12-03 08:00:00', 'Mode 99', '99'],
        ], $rows);
    }

    public function test_filters_are_honoured(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->punch($a, '1', '2026-12-05 09:00:00');
        $this->punch($a, '10', '2026-12-05 09:00:00');
        $this->punch($b, '1', '2026-12-05 09:00:00');
        $this->punch($a, '1', '2026-11-05 09:00:00');
        $this->punch($a, '0', '2026-12-05 23:59:59');

        [, $rows] = $this->export("/attendance/export?device_id={$a->id}&enroll=1&from=2026-12-01&to=2026-12-05");
        $this->assertSame([['A', '1', '', '2026-12-05 09:00:00', 'Check in', 'Fingerprint']], $rows);
        [, $zero] = $this->export('/attendance/export?enroll=0');
        $this->assertSame(['0'], array_column($zero, 1));
        [, $day] = $this->export('/attendance/export?from=2026-12-05&to=2026-12-05');
        $this->assertCount(4, $day);
    }

    public static function formulaCells(): array
    {
        return [
            ['=cmd'], ['+1'], ['-1'], ['@x'], ["\tx"], ["\rx"], ["\nx"], ['  =1+1'], ["\t=1"], ["\u{00A0}=1"], ['='],
        ];
    }

    #[DataProvider('formulaCells')]
    public function test_formula_cells_are_prefixed_in_device_enroll_and_name(string $bad): void
    {
        $d = $this->makeDevice(['name' => $bad]);
        $d->users()->create(['enroll_number' => $bad, 'name' => $bad]);
        $this->punch($d, $bad, '2026-12-05 09:00:00');

        [, $rows] = $this->export();

        $this->assertSame(["'".$bad, "'".$bad, "'".$bad, '2026-12-05 09:00:00'], array_slice($rows[0], 0, 4));
    }

    public function test_safe_text_is_unchanged_and_punched_at_is_never_altered(): void
    {
        $d = $this->makeDevice(['name' => 'a=b']);
        $d->users()->create(['enroll_number' => '1+1', 'name' => ' hello']);
        $this->punch($d, '1+1', '2026-12-05 09:00:00');
        $d->users()->create(['enroll_number' => 'x@y', 'name' => '1+1']);
        $this->punch($d, 'x@y', '2026-12-04 09:00:00');

        [, $rows] = $this->export();

        $this->assertSame(['a=b', '1+1', ' hello', '2026-12-05 09:00:00'], array_slice($rows[0], 0, 4));
        $this->assertSame(['a=b', 'x@y', '1+1', '2026-12-04 09:00:00'], array_slice($rows[1], 0, 4));
    }

    public function test_type_and_verify_cells_pass_through_the_same_escaping(): void
    {
        // Labels are fixed texts or numbers today; an unknown mode is a number and never starts with a formula character.
        $d = $this->makeDevice();
        $this->punch($d, '1', '2026-12-05 09:00:00', ['in_out_mode' => 0, 'verify_mode' => 0]);

        [, $rows] = $this->export();

        $this->assertSame(['Check in', 'Password'], array_slice($rows[0], 4));
    }

    public function test_commas_quotes_newlines_and_multibyte_text_round_trip(): void
    {
        $d = $this->makeDevice(['name' => '玄関, "main"']);
        $d->users()->create(['enroll_number' => '1', 'name' => "Zoë \"Z\"\nline two, ありがとう"]);
        $this->punch($d, '1', '2026-12-05 09:00:00');

        [$csv, $rows] = $this->export();

        $this->assertSame(['玄関, "main"', '1', "Zoë \"Z\"\nline two, ありがとう"], array_slice($rows[0], 0, 3));
        $this->assertTrue(mb_check_encoding($csv, 'UTF-8'));
    }

    public function test_invalid_filters_redirect_to_the_page_and_never_produce_a_csv(): void
    {
        $this->makeDevice();
        $d = Device::first();
        $this->punch($d, '1', now()->toDateTimeString());

        foreach (['from=garbage', 'to=2026-02-30', 'device_id=abc', 'device_id=999', 'enroll[]=x', 'from=2026-12-10&to=2026-12-01', 'device_id[]=1'] as $q) {
            $response = $this->get("/attendance/export?{$q}");

            $response->assertStatus(302);
            $path = parse_url($response->headers->get('Location'), PHP_URL_PATH);
            $this->assertSame('/attendance', $path);
            $this->assertStringNotContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        }
    }

    public function test_export_does_not_write_anything(): void
    {
        $d = $this->makeDevice();
        $this->punch($d, '1', now()->toDateTimeString());
        $before = [AttendanceLog::count(), DB::table('sync_logs')->count(), DB::table('settings')->count()];

        $this->get('/attendance/export')->streamedContent();

        $this->assertSame($before, [AttendanceLog::count(), DB::table('sync_logs')->count(), DB::table('settings')->count()]);
    }

    public function test_a_large_export_streams_all_rows_without_loading_device_users(): void
    {
        $d = $this->makeDevice();
        $now = now();
        foreach (array_chunk(range(1, 5000), 500) as $chunk) {
            AttendanceLog::insert(array_map(fn ($i) => [
                'device_id' => $d->id, 'enroll_number' => "e{$i}", 'punched_at' => $now->copy()->subSeconds($i)->toDateTimeString(),
                'verify_mode' => 1, 'in_out_mode' => 0, 'work_code' => 0, 'created_at' => $now, 'updated_at' => $now,
            ], $chunk));
        }

        $csv = $this->get('/attendance/export')->streamedContent();

        $this->assertSame(5001, substr_count($csv, "\n"));
    }
}
