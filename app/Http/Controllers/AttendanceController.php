<?php

namespace App\Http\Controllers;

use App\Http\Requests\AttendanceFilterRequest;
use App\Models\AttendanceLog;
use App\Models\Device;
use App\Support\CsvSafe;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AttendanceController extends Controller
{
    private const PER_PAGE = 50;

    /** In/out modes that count as coming in (check in, break in, overtime in). */
    private const IN_MODES = [0, 3, 4];

    public function index(AttendanceFilterRequest $request): Response|RedirectResponse
    {
        $filters = $request->filters();

        // An unusable `page` (junk, zero, negative, array) goes to page 1 without an error.
        $raw = $request->query('page');
        if ($raw !== null && (! is_string($raw) || ! ctype_digit($raw) || (int) $raw < 1)) {
            return redirect(AttendanceFilterRequest::urlFor($filters));
        }

        // A huge number is capped so it clamps to the last page instead of overflowing the offset.
        $page = $raw === null ? 1 : (strlen($raw) > 9 ? 999999999 : (int) $raw);
        $paginator = $request->apply(AttendanceLog::with('device:id,name'))
            ->paginate(self::PER_PAGE, ['*'], 'page', $page);

        // A page past the end goes to the last page (page 1 when there is nothing).
        if ($paginator->currentPage() > $paginator->lastPage()) {
            return redirect(AttendanceFilterRequest::urlFor($filters, $paginator->lastPage()));
        }

        $current = $paginator->currentPage();
        $last = $paginator->lastPage();

        return Inertia::render('Attendance/Index', [
            'logs' => fn () => [
                'data' => $paginator->getCollection()->map(fn (AttendanceLog $l) => [
                    'id' => $l->id,
                    'enroll_number' => $l->enroll_number,
                    'name' => $this->nameOf($l),
                    'punched_at' => $l->punched_at->toIso8601String(),
                    'date_label' => $l->punched_at->format('j M Y'),
                    'time_label' => $l->punched_at->format('H:i:s'),
                    'in_out_mode' => $l->in_out_mode,
                    'in_out_label' => $l->in_out_label,
                    'in_out_kind' => $this->kindOf($l->in_out_mode),
                    'verify_label' => $l->verify_label,
                    'device_id' => $l->device_id,
                    'device_name' => $l->device?->name,
                ])->values()->all(),
                'current_page' => $current,
                'last_page' => $last,
                'per_page' => self::PER_PAGE,
                'total' => $paginator->total(),
                'prev_url' => $current > 1 ? AttendanceFilterRequest::urlFor($filters, $current - 1) : null,
                'next_url' => $current < $last ? AttendanceFilterRequest::urlFor($filters, $current + 1) : null,
            ],
            'filters' => fn () => $filters,
            'options' => fn () => [
                'devices' => Device::orderBy('name')->get(['id', 'name'])->map(fn (Device $d) => ['id' => $d->id, 'name' => $d->name])->all(),
            ],
            'exportUrl' => fn () => AttendanceFilterRequest::exportUrlFor($filters),
        ]);
    }

    public function export(AttendanceFilterRequest $request): StreamedResponse
    {
        // `page` is ignored on purpose: the export always covers every matching row.
        $query = $request->apply(AttendanceLog::with('device:id,name'));

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fwrite($out, CsvSafe::BOM);
            CsvSafe::put($out, ['Device', 'Enroll No', 'Name', 'Punched At', 'Type', 'Verify']);
            $query->lazy()->each(fn (AttendanceLog $l) => CsvSafe::put($out, [
                CsvSafe::cell($l->device?->name),
                CsvSafe::cell($l->enroll_number),
                CsvSafe::cell($this->nameOf($l) ?? ''),
                $l->punched_at->toDateTimeString(),
                CsvSafe::cell($l->in_out_label),
                CsvSafe::cell($l->verify_label),
            ]));
            fclose($out);
        }, 'attendance-'.now()->format('Ymd-His').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** The joined name (full name kept in this app, else the device's), or null when missing or blank. */
    private function nameOf(AttendanceLog $log): ?string
    {
        $name = $log->getAttribute('person_name');

        return is_string($name) && trim($name) !== '' ? $name : null;
    }

    /** `in` for modes 0, 3, 4; `out` for the other known modes (1, 2, 5); `other` for anything else. */
    private function kindOf(int $mode): string
    {
        if (in_array($mode, self::IN_MODES, true)) {
            return 'in';
        }

        return array_key_exists($mode, AttendanceLog::IN_OUT_MODES) ? 'out' : 'other';
    }
}
