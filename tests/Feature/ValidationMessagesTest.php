<?php

namespace Tests\Feature;

use Tests\DeviceTestCase;

class ValidationMessagesTest extends DeviceTestCase
{
    private function errors(array $headers = []): array
    {
        return (array) $this->get('/devices', $headers)->viewData('page')['props']['errors'];
    }

    public function test_device_form_errors_use_friendly_names_and_keep_field_keys(): void
    {
        $this->from('/devices')->post('/devices', ['name' => '', 'ip' => 'abc def', 'port' => 0, 'machine_number' => 0], $this->inertia());

        $errors = $this->errors();
        $this->assertSame(['name', 'ip', 'port', 'machine_number'], array_keys($errors));
        $this->assertSame('The device name field is required.', $errors['name']);
        $this->assertSame('Enter a valid IPv4 address or hostname, for example 192.168.1.201 or device-01.local.', $errors['ip']);
        $this->assertSame('The port field must be between 1 and 65535.', $errors['port']);
        $this->assertSame('The machine number field must be at least 1.', $errors['machine_number']);
    }

    public function test_digits_and_dots_get_the_ipv4_message(): void
    {
        $this->from('/devices')->post('/devices', ['name' => 'A', 'ip' => '192.168.1.300', 'port' => 4370, 'machine_number' => 1], $this->inertia());

        $this->assertSame('Enter a valid IPv4 address, for example 192.168.1.201.', $this->errors()['ip']);
    }

    public function test_required_messages_for_missing_fields(): void
    {
        $this->from('/devices')->post('/devices', [], $this->inertia());

        $errors = $this->errors();
        $this->assertSame('The IP address or hostname field is required.', $errors['ip']);
        $this->assertSame('The machine number field is required.', $errors['machine_number']);
    }

    public function test_auto_sync_errors_use_friendly_names_and_keep_field_keys(): void
    {
        $this->from('/devices')->post('/auto-sync', ['enabled' => 'on', 'minutes' => 4], $this->inertia());

        $errors = (array) $this->errors()['autoSync'];
        $this->assertSame(['enabled', 'minutes'], array_keys($errors));
        $this->assertSame('The auto sync field must be true or false.', $errors['enabled']);
        $this->assertSame('Enter a whole number from 5 to 1440.', $errors['minutes']);
    }
}
