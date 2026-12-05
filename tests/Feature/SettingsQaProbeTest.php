<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\SyncLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SettingsQaProbeTest extends TestCase
{
    use RefreshDatabase;

    public function test_whitespace_url_and_username_with_push_on_are_required_errors(): void
    {
        $this->postJson('/payroll-sync', ['enabled' => true, 'url' => '   ', 'username' => "  \t"], ['X-Inertia' => 'true'])
            ->assertStatus(422)->assertJsonValidationErrors(['url', 'username']);
        $this->assertNull(Setting::find('push_url'));
    }

    public function test_whitespace_with_push_off_stores_empty_strings(): void
    {
        Setting::put('push_url', 'https://a.example.com');
        Setting::put('push_username', 'u');
        $this->post('/payroll-sync', ['enabled' => '0', 'url' => '   ', 'username' => '  ', 'interval' => ' 7 '])->assertSessionHasNoErrors();
        $this->assertSame('', Setting::get('push_url'));
        $this->assertSame('', Setting::get('push_username'));
        $this->assertSame('7', Setting::get('push_interval'));
        $this->assertStringContainsString('Website URL cleared, username cleared', SyncLog::where('type', 'settings')->value('message'));
    }

    public function test_odd_inputs_never_500(): void
    {
        foreach ([['enabled' => 1.0], ['enabled' => 'TRUE'], ['url' => ['x']], ['username' => ['x']], ['interval' => [1]], ['interval' => 7.5], ['interval' => '1e1'], ['url' => str_repeat('a', 300)], ['enabled' => 'on']] as $payload) {
            $r = $this->postJson('/payroll-sync', $payload + ['enabled' => false]);
            $this->assertContains($r->status(), [200, 302, 422], json_encode($payload));
        }
    }

    public function test_xss_username_stored_verbatim_and_escaped_in_props(): void
    {
        $this->post('/payroll-sync', ['enabled' => '1', 'url' => 'https://a.example.com', 'username' => '"><script>x</script>'])->assertSessionHasNoErrors();
        $html = $this->get('/settings')->getContent();
        $this->assertStringNotContainsString('<script>x</script>', $html);
    }

    public function test_embedded_credentials_and_no_host_rejected_off_and_on(): void
    {
        foreach (['https://u:p@pay.example.com', 'https://', 'pay.example.com', 'ftp://x.example.com'] as $u) {
            foreach ([true, false] as $on) {
                $this->post('/payroll-sync', ['enabled' => $on, 'url' => $u, 'username' => 'u'])->assertSessionHasErrors('url', null, 'payroll');
            }
        }
    }
}
