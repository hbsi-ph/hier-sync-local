<?php

namespace App\Http\Requests;

use App\Models\AttendanceLog;
use Carbon\Carbon;
use Closure;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Filters of the Attendance page and its CSV export (device_id, enroll, from, to).
 *
 * Invalid input never reaches the query: validation fails and redirects to a relative /attendance URL that keeps
 * only the valid filters (see getRedirectUrl), with the errors in the `filters` bag. `page` is not validated here
 * (the controller redirects an unusable page without an error), and the export ignores it.
 */
class AttendanceFilterRequest extends FormRequest
{
    public const ENROLL_MAX = 24;

    private const KEYS = ['device_id', 'enroll', 'from', 'to'];

    private const DATE_MESSAGE = 'Enter a valid date, for example 2026-12-05.';

    /** Errors reach the Attendance page under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'filters';

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return ['device_id' => 'device', 'enroll' => 'enroll number', 'from' => 'start date', 'to' => 'end date'];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $device = 'Choose a device from the list.';
        $enroll = 'Enter up to '.self::ENROLL_MAX.' characters.';

        return [
            'device_id.integer' => $device,
            'device_id.min' => $device,
            'device_id.exists' => $device,
            'enroll.string' => $enroll,
            'enroll.max' => $enroll,
            'from.date_format' => self::DATE_MESSAGE,
            'to.date_format' => self::DATE_MESSAGE,
        ];
    }

    /** Leading zeros on a device id are harmless (007 is device 7), so normalise before the exists check. */
    protected function prepareForValidation(): void
    {
        $id = $this->input('device_id');
        if (is_string($id) && ctype_digit($id) && strlen($id) <= 18) {
            $this->merge(['device_id' => (string) (int) $id]);
        }
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'device_id' => ['nullable', 'bail', 'integer', 'min:1', 'exists:devices,id'],
            'enroll' => ['nullable', 'bail', 'string', 'max:'.self::ENROLL_MAX],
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

    /** The end-before-start rule runs only when both dates are individually valid. */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                $errors = $validator->errors();
                $from = $this->input('from');
                $to = $this->input('to');

                if (is_string($from) && is_string($to) && trim($from) !== '' && trim($to) !== ''
                    && ! $errors->has('from') && ! $errors->has('to') && $to < $from) {
                    $errors->add('to', "The end date can't be before the start date.");
                }
            },
        ];
    }

    /** One hop to /attendance with the valid filters only (never the Referer, never an invalid key: no loop). */
    protected function getRedirectUrl(): string
    {
        $bad = array_keys($this->validator?->errors()->messages() ?? []);

        return self::urlFor($this->cleanFilters($bad));
    }

    /**
     * The validated filters as strings or null. Only call after validation passed.
     *
     * @return array{device_id: ?string, enroll: ?string, from: ?string, to: ?string}
     */
    public function filters(): array
    {
        return $this->cleanFilters([]);
    }

    /**
     * @param  array<int, string>  $exclude
     * @return array{device_id: ?string, enroll: ?string, from: ?string, to: ?string}
     */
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
     * @param  array<string, mixed>  $filters
     * @return array<string, string>
     */
    private static function queryFor(array $filters): array
    {
        $query = [];
        foreach (self::KEYS as $key) {
            if (isset($filters[$key]) && $filters[$key] !== '') {
                $query[$key] = $filters[$key];
            }
        }

        return $query;
    }

    /**
     * The URL of the Attendance page for these filters. Relative, whitelisted keys only.
     *
     * @param  array<string, mixed>  $filters
     */
    public static function urlFor(array $filters, ?int $page = null): string
    {
        $query = $page !== null && $page > 1 ? ['page' => $page] : [];
        $query += self::queryFor($filters);

        return '/attendance'.($query ? '?'.http_build_query($query) : '');
    }

    /**
     * The URL of the CSV export for these filters (never carries `page`).
     *
     * @param  array<string, mixed>  $filters
     */
    public static function exportUrlFor(array $filters): string
    {
        $query = self::queryFor($filters);

        return '/attendance/export'.($query ? '?'.http_build_query($query) : '');
    }

    /**
     * Applies the filters, the name join and the stable order (punched_at desc, id desc).
     *
     * The name comes from a 1:1 left join on device + enroll number (unique on device_users), so no row is
     * duplicated or lost and no DeviceUser is loaded separately.
     *
     * @param  Builder<AttendanceLog>  $query
     * @return Builder<AttendanceLog>
     */
    public function apply(Builder $query): Builder
    {
        $f = $this->filters();

        return $query
            ->leftJoin('device_users as du', function ($join) {
                $join->on('du.device_id', '=', 'attendance_logs.device_id')
                    ->on('du.enroll_number', '=', 'attendance_logs.enroll_number');
            })
            ->select('attendance_logs.*')
            ->selectRaw("COALESCE(NULLIF(du.display_name, ''), NULLIF(du.name, '')) as person_name")
            ->when($f['device_id'] !== null, fn ($q) => $q->where('attendance_logs.device_id', (int) $f['device_id']))
            ->when($f['enroll'] !== null, fn ($q) => $q->where('attendance_logs.enroll_number', $f['enroll']))
            ->when($f['from'] !== null, fn ($q) => $q->where('attendance_logs.punched_at', '>=', Carbon::createFromFormat('!Y-m-d', $f['from'])->startOfDay()))
            ->when($f['to'] !== null, fn ($q) => $q->where('attendance_logs.punched_at', '<=', Carbon::createFromFormat('!Y-m-d', $f['to'])->endOfDay()))
            ->orderByDesc('attendance_logs.punched_at')
            ->orderByDesc('attendance_logs.id');
    }
}
