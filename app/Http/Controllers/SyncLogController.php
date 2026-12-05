<?php

namespace App\Http\Controllers;

use App\Http\Requests\SyncLogFilterRequest;
use App\Models\Device;
use App\Models\SyncLog;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SyncLogController extends Controller
{
    private const PER_PAGE = 50;

    public function index(SyncLogFilterRequest $request): Response|RedirectResponse
    {
        $filters = $request->filters();

        // An unusable `page` (junk, zero, negative, array) goes to page 1 without an error.
        $raw = $request->query('page');
        if ($raw !== null && (! is_string($raw) || ! ctype_digit($raw) || (int) $raw < 1)) {
            return redirect(SyncLogFilterRequest::urlFor($filters));
        }

        $paginator = $request->apply(SyncLog::query())->paginate(self::PER_PAGE, ['*'], 'page', $raw === null ? 1 : (int) $raw);

        // A page past the end goes to the last page (page 1 when there is nothing).
        if ($paginator->currentPage() > $paginator->lastPage()) {
            return redirect(SyncLogFilterRequest::urlFor($filters, $paginator->lastPage()));
        }

        $current = $paginator->currentPage();
        $last = $paginator->lastPage();

        return Inertia::render('SyncLogs/Index', [
            'logs' => fn () => [
                'data' => $paginator->getCollection()->map(fn (SyncLog $l) => [
                    'id' => $l->id,
                    'time' => $l->created_at?->toIso8601String(),
                    'type' => $l->type,
                    'type_label' => $l->type_label,
                    'level' => $l->level,
                    'device_name' => $l->device_name,
                    'device_serial' => $l->device_serial,
                    'records' => $l->records,
                    'duration_ms' => $l->duration_ms,
                    'message' => $l->message,
                ])->values()->all(),
                'current_page' => $current,
                'last_page' => $last,
                'per_page' => self::PER_PAGE,
                'total' => $paginator->total(),
                'prev_url' => $current > 1 ? SyncLogFilterRequest::urlFor($filters, $current - 1) : null,
                'next_url' => $current < $last ? SyncLogFilterRequest::urlFor($filters, $current + 1) : null,
            ],
            'filters' => fn () => $filters,
            'options' => fn () => [
                'devices' => Device::orderBy('name')->get(['id', 'name'])->map(fn (Device $d) => ['id' => $d->id, 'name' => $d->name])->all(),
                'types' => collect(SyncLog::TYPES)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values()->all(),
                'levels' => collect(SyncLogFilterRequest::LEVELS)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values()->all(),
            ],
            'retention' => SyncLog::RETENTION_DAYS,
            'stats' => fn () => [
                'errors24h' => SyncLog::where('level', 'error')->where('created_at', '>=', now()->subDay())->count(),
                'pushed24h' => (int) SyncLog::where('type', 'push')->where('level', 'success')->where('created_at', '>=', now()->subDay())->sum('records'),
            ],
        ]);
    }

    public function export(SyncLogFilterRequest $request): StreamedResponse
    {
        // `page` is ignored on purpose: the export always covers every matching row.
        $query = $request->apply(SyncLog::query());

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            $this->csvRow($out, ['Time', 'Type', 'Level', 'Device', 'Serial', 'Records', 'Duration ms', 'Message']);
            $query->lazy()->each(fn (SyncLog $l) => $this->csvRow($out, [
                $this->safeCell($l->created_at?->toDateTimeString()), $this->safeCell($l->type_label), $this->safeCell($l->level),
                $this->safeCell($l->device_name), $this->safeCell($l->device_serial),
                $l->records, $l->duration_ms, $this->safeCell($l->message),
            ]));
            fclose($out);
        }, 'sync-logs-'.now()->format('Ymd-His').'.csv', ['Content-Type' => 'text/csv']);
    }

    /** @param  resource  $out */
    private function csvRow($out, array $row): void
    {
        // Explicit empty escape character: RFC 4180 quoting and no PHP 8.4 deprecation notice.
        fputcsv($out, $row, ',', '"', '');
    }

    /** Neutralises spreadsheet formulas (=, +, -, @, tab, CR) in text that comes from devices and servers. */
    private function safeCell(?string $value): ?string
    {
        return $value !== null && preg_match('/^[=+\-@\t\r]/', $value) ? "'".$value : $value;
    }
}
