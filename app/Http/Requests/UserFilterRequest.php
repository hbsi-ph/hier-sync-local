<?php

namespace App\Http\Requests;

use App\Models\DeviceUser;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Filters of the Users page (device_id, q).
 *
 * Invalid input never reaches the query: validation fails and redirects to a relative /users URL that keeps only
 * the valid filters (see getRedirectUrl), with the errors in the `filters` bag. `page` is not validated here (the
 * controller redirects an unusable page without an error). Unknown parameters are ignored.
 */
class UserFilterRequest extends FormRequest
{
    public const SEARCH_MAX = 100;

    private const KEYS = ['device_id', 'q'];

    /** Errors reach the Users page under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'filters';

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return ['device_id' => 'device', 'q' => 'search text'];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $device = 'Choose a device from the list.';
        $search = 'Search text can be up to 100 characters.';

        return [
            'device_id.integer' => $device,
            'device_id.min' => $device,
            'device_id.exists' => $device,
            'q.string' => $search,
            'q.max' => $search,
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
            'q' => ['nullable', 'bail', 'string', 'max:'.self::SEARCH_MAX],
        ];
    }

    /** One hop to /users with the valid filters only (never the Referer, never an invalid key: no loop). */
    protected function getRedirectUrl(): string
    {
        $bad = array_keys($this->validator?->errors()->messages() ?? []);

        return self::urlFor($this->cleanFilters($bad));
    }

    /**
     * The validated filters as strings or null. Only call after validation passed.
     *
     * @return array{device_id: ?string, q: ?string}
     */
    public function filters(): array
    {
        return $this->cleanFilters([]);
    }

    /**
     * @param  array<int, string>  $exclude
     * @return array{device_id: ?string, q: ?string}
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
     * The URL of the Users page for these filters. Relative, whitelisted keys only.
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

        return '/users'.($query ? '?'.http_build_query($query) : '');
    }

    /** Escapes LIKE wildcards so `%`, `_` and the backslash match literally (pair with ESCAPE). */
    public static function escapeLike(string $term): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term);
    }

    /**
     * Applies the filters and the stable order (device, enroll number numerically, id).
     *
     * @param  Builder<DeviceUser>  $query
     * @return Builder<DeviceUser>
     */
    public function apply(Builder $query): Builder
    {
        $f = $this->filters();

        return $query
            ->when($f['device_id'] !== null, fn ($q) => $q->where('device_id', (int) $f['device_id']))
            ->when($f['q'] !== null, fn ($q) => $q->where(function ($q) use ($f) {
                $term = '%'.self::escapeLike($f['q']).'%';
                foreach (['name', 'display_name', 'enroll_number', 'card_number'] as $column) {
                    $q->orWhereRaw($column." LIKE ? ESCAPE '\\'", [$term]);
                }
            }))
            ->orderBy('device_id')
            ->orderByRaw('CAST(enroll_number AS INTEGER)')
            ->orderBy('id');
    }
}
