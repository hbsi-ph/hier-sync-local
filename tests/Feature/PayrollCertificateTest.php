<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Services\LogPusher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PayrollCertificateTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Not faked on purpose: Http::fake never reaches cURL, so it would hide an option Guzzle refuses.
     * Port 1 on this machine is closed, so nothing leaves the PC.
     */
    public function test_the_real_https_client_gets_as_far_as_connecting(): void
    {
        Setting::put('push_enabled', '1');
        Setting::put('push_url', 'https://127.0.0.1:1');
        Setting::put('push_username', 'sync-user');
        config(['sync.password' => 's3cret', 'sync.connect_timeout' => 3]);

        $result = app(LogPusher::class)->test();

        $this->assertFalse($result['ok']);
        $this->assertStringContainsString('cURL error', $result['message']);
    }
}
