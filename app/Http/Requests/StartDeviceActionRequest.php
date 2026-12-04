<?php

namespace App\Http\Requests;

use App\Enums\DeviceAction;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Validation\Rule;

class StartDeviceActionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** The action endpoints always answer in JSON (422), even without an Accept header. */
    protected function failedValidation(Validator $validator): void
    {
        throw new HttpResponseException(response()->json([
            'message' => $validator->errors()->first(),
            'errors' => $validator->errors()->toArray(),
        ], 422));
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'action' => ['required', 'string', Rule::in(DeviceAction::requestable())],
        ];
    }
}
