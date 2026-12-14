<?php

namespace App\Http\Requests;

use App\Models\DeviceUser;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Edit of one user (name, card number, enabled) before it is written to the device.
 *
 * `enabled`: absent, null and blank all mean "leave the device state alone"; only a real boolean changes it.
 * A card of only zeros means "clear the card". A card another user on the same device already holds (compared
 * numerically, so 007 equals 7) is a field error raised here, before any device call.
 */
class UserUpdateRequest extends FormRequest
{
    /** Errors reach the Edit dialog under this Inertia error bag (see docs/INTERNAL-API.md). */
    protected $errorBag = 'user';

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return ['name' => 'name', 'card_number' => 'card number', 'enabled' => 'enabled'];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $card = 'Enter 1 to 10 digits, or leave it empty to clear the card.';
        $name = 'Enter a name of up to 60 characters.';

        return [
            'name.string' => $name,
            'name.max' => $name,
            'card_number.digits_between' => $card,
        ];
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'name' => ['nullable', 'bail', 'string', 'max:60'],
            'card_number' => ['nullable', 'bail', 'digits_between:1,10'],
            'enabled' => ['nullable', 'boolean'],
        ];
    }

    /** @return array<int, callable> */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($validator->errors()->has('card_number')) {
                    return;
                }

                $card = $this->card();
                $user = $this->route('user');
                if ($card === '' || ! $user instanceof DeviceUser) {
                    return;
                }

                $wanted = ltrim($card, '0');
                $taken = DeviceUser::where('device_id', $user->device_id)
                    ->where('id', '!=', $user->id)
                    ->whereNotNull('card_number')
                    ->pluck('card_number')
                    ->contains(fn ($stored) => ltrim((string) $stored, '0') === $wanted);

                if ($taken) {
                    $validator->errors()->add('card_number', "Card {$card} is already assigned to another user on this device.");
                }
            },
        ];
    }

    /** The card to write: '' clears it (blank or all zeros), else the digits as typed. */
    public function card(): string
    {
        $card = (string) ($this->input('card_number') ?? '');

        return ltrim($card, '0') === '' ? '' : $card;
    }

    /** The full name to write, or null to leave the name alone. */
    public function fullName(): ?string
    {
        $name = $this->input('name');

        return is_string($name) && trim($name) !== '' ? trim($name) : null;
    }

    /** True or false changes the device state; null leaves it alone. */
    public function enabled(): ?bool
    {
        $value = $this->input('enabled');

        return $value === null || $value === '' ? null : filter_var($value, FILTER_VALIDATE_BOOLEAN);
    }
}
