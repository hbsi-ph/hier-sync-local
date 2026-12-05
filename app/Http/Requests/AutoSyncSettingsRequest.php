<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class AutoSyncSettingsRequest extends FormRequest
{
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
    public function rules(): array
    {
        return [
            'enabled' => 'required|boolean',
            'minutes' => 'required|integer|between:5,1440',
        ];
    }
}
