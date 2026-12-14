<?php

namespace App\Http\Requests;

use App\Services\LogPusher;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Payroll push settings (switch, URL, username, interval). The password never passes through here. */
class SyncSettingsRequest extends FormRequest
{
    /** Errors reach the Settings page under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'payroll';

    public function authorize(): bool
    {
        return true;
    }

    /**
     * Absent or null `enabled` means off. Recognised boolean spellings are cast so `required_if` sees a real
     * boolean; anything else (arrays, "abc", "on") is left as is and fails the `boolean` rule.
     */
    protected function prepareForValidation(): void
    {
        $value = $this->input('enabled');

        if ($value === null) {
            $this->merge(['enabled' => false]);

            return;
        }

        $cast = match (true) {
            $value === true, $value === 1, $value === '1', $value === 'true' => true,
            $value === false, $value === 0, $value === '0', $value === 'false' => false,
            default => $value,
        };
        $this->merge(['enabled' => $cast]);
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'enabled' => 'push switch',
            'url' => 'website address',
            'username' => 'username',
            'interval' => 'auto push interval',
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        return [
            'url.required' => 'Enter the website address.',
            'username.required' => 'Enter the username.',
            'interval.integer' => 'Enter a whole number from 1 to 60.',
            'interval.min' => 'Enter a whole number from 1 to 60.',
            'interval.max' => 'Enter a whole number from 1 to 60.',
        ];
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $pushOn = fn (): bool => $this->input('enabled') === true;

        return [
            'enabled' => ['boolean'],
            'url' => [
                Rule::requiredIf($pushOn),
                'nullable',
                'string',
                'max:255',
                function (string $attribute, mixed $value, Closure $fail): void {
                    if (is_string($value) && trim($value) !== '' && LogPusher::normalizeUrl($value) === null) {
                        $fail('Enter a valid https:// website address.');
                    }
                },
            ],
            'username' => [Rule::requiredIf($pushOn), 'nullable', 'string', 'max:255'],
            'interval' => ['nullable', 'integer', 'min:1', 'max:60'],
        ];
    }
}
