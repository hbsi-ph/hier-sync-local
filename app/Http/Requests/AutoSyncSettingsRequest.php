<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class AutoSyncSettingsRequest extends FormRequest
{
    /** Errors reach the Settings page under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'autoSync';

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'enabled' => 'auto sync',
            'minutes' => 'sync interval',
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $text = 'Enter a whole number from 5 to 1440.';

        return [
            'minutes.required' => $text,
            'minutes.integer' => $text,
            'minutes.between' => $text,
        ];
    }

    /** @return array<string, string> */
    public function rules(): array
    {
        return [
            'enabled' => 'required|boolean',
            'minutes' => 'required|integer|between:5,1440',
        ];
    }
}
