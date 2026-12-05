<?php

namespace App\Http\Requests;

use App\Rules\HostnameOrIpv4;
use Illuminate\Foundation\Http\FormRequest;

class DeviceRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'name' => 'device name',
            'ip' => 'IP address or hostname',
            'port' => 'port',
            'machine_number' => 'machine number',
        ];
    }

    /** @return array<string, array<int, mixed>> */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:100'],
            'ip' => ['required', 'string', 'max:100', new HostnameOrIpv4],
            'port' => ['required', 'integer', 'between:1,65535'],
            'machine_number' => ['required', 'integer', 'min:1'],
        ];
    }
}
