<?php

namespace App\Http\Requests;

use App\Models\SyncLog;
use Carbon\Carbon;
use Closure;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Filters of the Sync logs page and its CSV export (device_id, type, level, from, to).
 *
 * Invalid input never reaches the query: validation fails and redirects to a relative /sync-logs URL that keeps
 * only the valid filters (see getRedirectUrl), with the errors in the `filters` bag. `page` is not validated here
 * (the controller redirects an unusable page without an error), and the export ignores it.
 */
class SyncLogFilterRequest extends FormRequest
{
    public const LEVELS = ['success' => 'Success', 'error' => 'Error', 'warning' => 'Warning', 'info' => 'Info'];

    private const KEYS = ['device_id', 'type', 'level', 'from', 'to'];

    private const DATE_MESSAGE = 'Enter a valid date, for example 2026-12-05.';

    /** Errors reach the Sync logs page under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'filters';

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'device_id' => 'device',
            'type' => 'type',
            'level' => 'level',
            'from' => 'start date',
            'to' => 'end date',
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $device = 'Choose a device from the list.';
        $type = 'Choose a type from the list.';
        $level = 'Choose a level from the list.';

        return [
            'device_id.integer' => $device,
            'device_id.min' => $device,
            'device_id.exists' => $device,
            'type.string' => $type,
            'type.in' => $type,
            'level.string' => $level,
            'level.in' => $level,
            'from.date_format' => self::DATE_MESSAGE,
            'to.date_format' => self::DATE_MESSAGE,
        ];
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'device_id' => ['nullable', 'bail', 'integer', 'min:1', 'exists:devices,id'],
            'type' => ['nullable', 'bail', 'string', 'in:'.implode(',', array_keys(SyncLog::TYPES))],
            'level' => ['nullable', 'bail', 'string', 'in:'.implode(',', array_keys(self::LEVELS))],
            'from' => ['nullable', 'bail', 'date_format:Y-m-d', $this->realDate(...)],
            'to' => ['nullable', 'bail', 'date_format:Y-m-d', $this->realDate(...)],
        ];
    }

    /** `date_format` plus a round-trip check so 2026-02-30 or 0000-00-00 cannot roll over silently. */
    private function realDate(string $attribute, mixed $value, Closure $fail): void
    {
        try {
            $date = is_string($value) ? Carbon::createFromFormat('!Y-m-d', $value) : false;
        } catch (\Throwable) {
            $date = false;
        }

        if (! $date || $date->format('Y-m-d') !== $value || $date->year < 1) {
            $fail(self::DATE_MESSAGE);
        }
    }

    /**
     * The end-before-start rule runs only when both dates are individually valid, so one bad date never
     * cascades into an error (and a dropped filter) on the other.
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                $errors = $validator->errors();
                $from = $this->input('from');
                $to = $this->input('to');

                if (is_string($from) && is_string($to) && $from !== '' && $to !== ''
                    && ! $errors->has('from') && ! $errors->has('to') && $to < $from) {
                    $errors->add('to', "The end date can't be before the start date.");
                }
            },
        ];
    }

    /** One hop to /sync-logs with the valid filters only (never the Referer, never an invalid key: no loop). */
    protected function getRedirectUrl(): string
    {
        $bad = array_keys($this->validator?->errors()->messages() ?? []);

        return self::urlFor($this->cleanFilters($bad));
    }

    /**
     * The validated filters as strings or null. Only call after validation passed.
     *
     * @return array{device_id: ?string, type: ?string, level: ?string, from: ?string, to: ?string}
     */
    public function filters(): array
    {
        return $this->cleanFilters([]);
    }

    /** @param  array<int, string>  $exclude */
    private function cleanFilters(array $exclude): array
    {
        $out = [];
        foreach (self::KEYS as $key) {
            $value = $this->input($key);
            $usable = ! in_array($key, $exclude, true) && is_string($value) && trim($value) !== '';
            $out[$key] = $usable ? ($key === 'device_id' ? (string) (int) $value : trim($value)) : null;
        }

        return $out;
    }

    /**
     * The URL of the Sync logs page for these filters. Relative, whitelisted keys only.
     *
     * @param  array<string, mixed>  $filters
     */
    public static function urlFor(array $filters, ?int $page = null): string
    {
        $query = [];
        if ($page !== null && $page > 1) {
            $query['page'] = $page;
        }
        foreach (self::KEYS as $key) {
            if (isset($filters[$key]) && $filters[$key] !== '') {
                $query[$key] = $filters[$key];
            }
        }

        return '/sync-logs'.($query ? '?'.http_build_query($query) : '');
    }

    /** @param  Builder<SyncLog>  $query */
    public function apply(Builder $query): Builder
    {
        $f = $this->filters();

        return $query->orderByDesc('id')
            ->when($f['device_id'], fn ($q, $v) => $q->where('device_id', (int) $v))
            ->when($f['type'], fn ($q, $v) => $q->where('type', $v))
            ->when($f['level'], fn ($q, $v) => $q->where('level', $v))
            ->when($f['from'], fn ($q, $v) => $q->where('created_at', '>=', Carbon::createFromFormat('!Y-m-d', $v)->startOfDay()))
            ->when($f['to'], fn ($q, $v) => $q->where('created_at', '<=', Carbon::createFromFormat('!Y-m-d', $v)->endOfDay()));
    }
}
