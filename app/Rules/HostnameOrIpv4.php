<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/** A valid IPv4 address or hostname. A value made only of digits and dots must be a valid IPv4. IPv6 is rejected. */
class HostnameOrIpv4 implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) || $value === '' || strlen($value) > 100) {
            $fail('Enter a valid IPv4 address or hostname, for example 192.168.1.201 or device-01.local.');

            return;
        }

        if (preg_match('/^[0-9.]+$/', $value)) {
            if (filter_var($value, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) === false) {
                $fail('Enter a valid IPv4 address, for example 192.168.1.201.');
            }

            return;
        }

        $label = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
        if (! preg_match("/^{$label}(?:\\.{$label})*$/D", $value)) {
            $fail('Enter a valid IPv4 address or hostname, for example 192.168.1.201 or device-01.local.');
        }
    }
}
