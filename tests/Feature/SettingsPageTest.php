<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\SyncLog;
use App\Services\LogPusher;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\DeviceTestCase;

class SettingsPageTest extends DeviceTestCase
{
    private const URL = 'https://pay.example.com';

    /** @return array<string, mixed> */
    private function valid(array $over = []): array
    {
        return array_merge(['enabled' => true, 'url' => self::URL, 'username' => 'sync-user', 'interval' => 5], $over);
    }

    private function seedBackoff(): void
    {
        Setting::put('push_failures', 5);
        Setting::put('push_next_attempt_at', time() + 3600);
    }

    public function test_props_shape_and_defaults_on_an_empty_database(): void
    {
        $this->get('/settings')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Settings/Index')
            ->where('payroll', ['enabled' => false, 'url' => '', 'username' => '', 'interval' => 2, 'httpAllowed' => false])
            ->where('autoSync', ['enabled' => true, 'minutes' => 30])
            ->has('flash')
            ->has('appVersion'));
    }

    public function test_props_reflect_saved_settings_and_clamp_values(): void
    {
        Setting::put('push_enabled', '1');
        Setting::put('push_url', self::URL);
        Setting::put('push_username', 'u');
        Setting::put('push_interval', '999');
        Setting::put('auto_sync_minutes', '1');

        $this->get('/settings')->assertInertia(fn (Assert $page) => $page
            ->where('payroll.enabled', true)->where('payroll.url', self::URL)->where('payroll.username', 'u')
            ->where('payroll.interval', 60)->where('autoSync.minutes', 5));

        Setting::put('push_interval', 'abc');
        $this->get('/settings')->assertInertia(fn (Assert $page) => $page->where('payroll.interval', 1));
        Setting::put('auto_sync_minutes', '99999');
        $this->get('/settings')->assertInertia(fn (Assert $page) => $page->where('autoSync.minutes', 1440));
    }

    public function test_http_allowed_only_in_the_local_environment(): void
    {
        $this->get('/settings')->assertInertia(fn (Assert $page) => $page->where('payroll.httpAllowed', false));

        $this->app['env'] = 'local';
        $this->get('/settings')->assertInertia(fn (Assert $page) => $page->where('payroll.httpAllowed', true));
    }

    public function test_no_secret_in_props_or_page_html(): void
    {
        config(['sync.password' => 's3cret']);
        $envName = 'HIER_PUSH_PASSWORD';
        putenv($envName.'=s3cret');
        Setting::put('push_username', 'sync-user');

        try {
            $response = $this->get('/settings')->assertOk();
            $html = $response->getContent();
            $props = $response->viewData('page')['props'];
        } finally {
            putenv($envName);
        }

        $this->assertStringNotContainsString('s3cret', $html);
        $this->assertArrayNotHasKey('password', $props['payroll']);
        $this->assertArrayNotHasKey('password', $props);
    }

    public function test_props_are_lazy_on_partial_reload(): void
    {
        $this->get('/settings', $this->inertia([
            'X-Inertia-Partial-Component' => 'Settings/Index',
            'X-Inertia-Partial-Data' => 'autoSync',
        ]))->assertOk()->assertJsonMissingPath('props.payroll')->assertJsonPath('props.autoSync.minutes', 30);
    }

    public function test_save_with_push_on(): void
    {
        $this->from('/settings')->post('/payroll-sync', $this->valid(['url' => self::URL.'/', 'username' => ' u2 ']))
            ->assertRedirect('/settings')
            ->assertSessionHasNoErrors()
            ->assertSessionHas('ok', 'Payroll sync settings saved.');

        $this->assertSame('1', Setting::get('push_enabled'));
        $this->assertSame(self::URL, Setting::get('push_url'));
        $this->assertSame('u2', Setting::get('push_username'));
        $this->assertSame('5', Setting::get('push_interval'));
    }

    public function test_json_and_form_posts_behave_the_same(): void
    {
        $this->postJson('/payroll-sync', $this->valid())->assertSessionHasNoErrors();
        $this->assertSame(self::URL, Setting::get('push_url'));

        Setting::put('push_url', '');
        $this->post('/payroll-sync', ['enabled' => '1', 'url' => self::URL, 'username' => 'sync-user', 'interval' => '5'])
            ->assertSessionHasNoErrors();
        $this->assertSame(self::URL, Setting::get('push_url'));
    }

    public function test_push_on_requires_url_and_username_and_saves_nothing(): void
    {
        foreach (['', '   ', null] as $empty) {
            $this->post('/payroll-sync', $this->valid(['url' => $empty]))->assertSessionHasErrors('url', null, 'payroll');
            $this->post('/payroll-sync', $this->valid(['username' => $empty]))->assertSessionHasErrors('username', null, 'payroll');
        }
        $this->post('/payroll-sync', ['enabled' => true, 'username' => 'u'])->assertSessionHasErrors('url', null, 'payroll');
        $this->post('/payroll-sync', ['enabled' => '1', 'url' => '', 'username' => ''])
            ->assertSessionHasErrors(['url', 'username'], null, 'payroll');

        $this->assertNull(Setting::get('push_url'));
        $this->assertNull(Setting::get('push_enabled'));
        $this->assertSame(0, SyncLog::where('type', 'settings')->count());
    }

    public function test_push_off_allows_clearing_url_and_username(): void
    {
        Setting::put('push_url', self::URL);
        Setting::put('push_username', 'u');

        $this->post('/payroll-sync', ['enabled' => false, 'url' => '', 'username' => '', 'interval' => 2])
            ->assertSessionHasNoErrors();

        $this->assertSame('', Setting::get('push_url'));
        $this->assertSame('', Setting::get('push_username'));
        $this->assertSame('0', Setting::get('push_enabled'));
    }

    public function test_push_off_with_values_omitted_or_blank_stores_empty_strings(): void
    {
        Setting::put('push_url', self::URL);
        $this->post('/payroll-sync', ['enabled' => false])->assertSessionHasNoErrors();
        $this->assertSame('', Setting::get('push_url'));
        $this->assertSame('', Setting::get('push_username'));

        Setting::put('push_url', self::URL);
        $this->post('/payroll-sync', ['enabled' => false, 'url' => '   ', 'username' => '   '])->assertSessionHasNoErrors();
        $this->assertSame('', Setting::get('push_url'));
        $this->assertSame('', Setting::get('push_username'));
    }

    public function test_request_without_enabled_is_valid_and_means_off(): void
    {
        Setting::put('push_enabled', '1');

        $this->post('/payroll-sync', ['url' => self::URL, 'username' => 'u'])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('push_enabled'));

        Setting::put('push_enabled', '1');
        $this->post('/payroll-sync', ['enabled' => null, 'url' => self::URL, 'username' => 'u'])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('push_enabled'));
    }

    public function test_enabled_spellings_are_cast(): void
    {
        foreach ([true, 1, '1', 'true'] as $on) {
            Setting::put('push_enabled', '0');
            $this->post('/payroll-sync', ['enabled' => $on, 'url' => '', 'username' => 'u'])
                ->assertSessionHasErrors('url', null, 'payroll');
            $this->post('/payroll-sync', $this->valid(['enabled' => $on]))->assertSessionHasNoErrors();
            $this->assertSame('1', Setting::get('push_enabled'));
        }
        foreach ([false, 0, '0', 'false'] as $off) {
            Setting::put('push_enabled', '1');
            $this->post('/payroll-sync', $this->valid(['enabled' => $off]))->assertSessionHasNoErrors();
            $this->assertSame('0', Setting::get('push_enabled'));
        }
    }

    public function test_enabled_garbage_is_a_validation_error_not_a_server_error(): void
    {
        Setting::put('push_enabled', '1');
        foreach (['abc', 'on', 'yes', ['x'], 2] as $bad) {
            $this->postJson('/payroll-sync', $this->valid(['enabled' => $bad]))
                ->assertStatus(422)->assertJsonValidationErrors('enabled');
            $this->post('/payroll-sync', $this->valid(['enabled' => $bad]))->assertSessionHasErrors('enabled', null, 'payroll');
        }
        $this->assertSame('1', Setting::get('push_enabled'));
        $this->assertNull(Setting::get('push_url'));
    }

    public function test_invalid_urls_are_rejected_with_push_on_or_off(): void
    {
        $bad = ['http://pay.example.com', 'ftp://pay.example.com', 'https://u:p@pay.example.com', 'https://', 'not a url'];
        foreach ([true, false] as $enabled) {
            foreach ($bad as $url) {
                $this->post('/payroll-sync', $this->valid(['enabled' => $enabled, 'url' => $url]))
                    ->assertSessionHasErrors(['url' => 'Enter a valid https:// website address.'], null, 'payroll');
            }
        }
        $this->assertNull(Setting::get('push_url'));
    }

    public function test_plain_http_is_accepted_only_in_local(): void
    {
        $this->post('/payroll-sync', $this->valid(['url' => 'http://pay.test']))->assertSessionHasErrors('url', null, 'payroll');

        // Outside the testing environment CSRF is enforced, so send a real token.
        $this->app['env'] = 'local';
        $this->withSession(['_token' => 'tok'])
            ->post('/payroll-sync', $this->valid(['url' => 'http://pay.test', '_token' => 'tok']))
            ->assertSessionHasNoErrors();
        $this->assertSame('http://pay.test', Setting::get('push_url'));
    }

    public function test_long_and_non_string_values_are_validation_errors(): void
    {
        $this->post('/payroll-sync', $this->valid(['url' => 'https://'.str_repeat('a', 250).'.com']))->assertSessionHasErrors('url', null, 'payroll');
        $this->post('/payroll-sync', $this->valid(['username' => str_repeat('u', 256)]))->assertSessionHasErrors('username', null, 'payroll');
        $this->postJson('/payroll-sync', $this->valid(['url' => ['x'], 'username' => ['y']]))
            ->assertStatus(422)->assertJsonValidationErrors(['url', 'username']);
        $this->assertNull(Setting::get('push_url'));
    }

    public function test_interval_bounds(): void
    {
        foreach ([0, 61, -1, '7.5', 'abc', 99999999999] as $bad) {
            $this->post('/payroll-sync', $this->valid(['interval' => $bad]))->assertSessionHasErrors('interval', null, 'payroll');
        }
        foreach ([1, 60] as $ok) {
            $this->post('/payroll-sync', $this->valid(['interval' => $ok]))->assertSessionHasNoErrors();
            $this->assertSame((string) $ok, Setting::get('push_interval'));
        }
    }

    public function test_omitted_or_blank_interval_defaults_to_two_and_is_logged(): void
    {
        Setting::put('push_interval', '10');

        $this->post('/payroll-sync', $this->valid(['interval' => '']))->assertSessionHasNoErrors();
        $this->assertSame('2', Setting::get('push_interval'));
        $this->assertStringContainsString('push interval set to 2 min', SyncLog::where('type', 'settings')->value('message'));

        $this->post('/payroll-sync', ['enabled' => true, 'url' => self::URL, 'username' => 'sync-user'])->assertSessionHasNoErrors();
        $this->assertSame('2', Setting::get('push_interval'));
    }

    public function test_error_messages_use_friendly_attribute_names(): void
    {
        $errors = $this->postJson('/payroll-sync', ['enabled' => true, 'url' => '', 'username' => '', 'interval' => 0])->json('errors');

        $this->assertSame('Enter the website address.', $errors['url'][0]);
        $this->assertSame('Enter the username.', $errors['username'][0]);
        $this->assertSame('Enter a whole number from 1 to 60.', $errors['interval'][0]);
    }

    public function test_changes_are_logged_with_cleared_wording(): void
    {
        Setting::put('push_url', self::URL);
        Setting::put('push_username', 'u');
        Setting::put('push_enabled', '0');
        Setting::put('push_interval', '2');

        $this->post('/payroll-sync', ['enabled' => false, 'url' => '', 'username' => '', 'interval' => 2])->assertSessionHasNoErrors();

        $log = SyncLog::where('type', 'settings')->sole();
        $this->assertSame('info', $log->level);
        $this->assertSame('Website URL cleared, username cleared.', $log->message);
    }

    public function test_changes_are_logged_for_set_values_without_the_username(): void
    {
        $this->post('/payroll-sync', $this->valid(['username' => 'secretish-name']))->assertSessionHasNoErrors();

        $message = SyncLog::where('type', 'settings')->sole()->message;
        $this->assertSame('Website URL set to '.self::URL.', username changed, push interval set to 5 min, push turned on.', $message);
        $this->assertStringNotContainsString('secretish-name', $message);
    }

    public function test_saving_identical_values_writes_no_log(): void
    {
        $this->post('/payroll-sync', $this->valid())->assertSessionHasNoErrors();
        SyncLog::where('type', 'settings')->delete();

        $this->post('/payroll-sync', $this->valid())->assertSessionHasNoErrors();
        $this->assertSame(0, SyncLog::where('type', 'settings')->count());
    }

    public function test_successful_save_resets_the_backoff(): void
    {
        $this->seedBackoff();
        $this->post('/payroll-sync', $this->valid())->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('push_failures'));
        $this->assertSame('0', Setting::get('push_next_attempt_at'));

        $this->seedBackoff();
        $this->post('/payroll-sync', ['enabled' => false, 'url' => '', 'username' => ''])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('push_failures'));
    }

    public function test_failed_save_leaves_the_backoff_and_settings_untouched(): void
    {
        Setting::put('push_url', self::URL);
        Setting::put('push_interval', '9');
        $this->seedBackoff();
        $next = Setting::get('push_next_attempt_at');

        $this->post('/payroll-sync', $this->valid(['url' => 'http://bad.example.com', 'interval' => 3]))->assertSessionHasErrors('url', null, 'payroll');

        $this->assertSame('5', Setting::get('push_failures'));
        $this->assertSame($next, Setting::get('push_next_attempt_at'));
        $this->assertSame(self::URL, Setting::get('push_url'));
        $this->assertSame('9', Setting::get('push_interval'));
        $this->assertNull(Setting::get('push_enabled'));
    }

    public function test_extra_fields_and_password_are_ignored(): void
    {
        $this->post('/payroll-sync', $this->valid(['password' => 'hunter2', 'push_password' => 'hunter2', 'push_failures' => 99]))
            ->assertSessionHasNoErrors();

        $this->assertSame('0', Setting::get('push_failures'));
        $this->assertNull(Setting::get('push_password'));
        $this->assertSame(0, Setting::where('value', 'like', '%hunter2%')->count());
        $this->assertSame(0, SyncLog::where('message', 'like', '%hunter2%')->count());
    }

    public function test_the_two_forms_use_separate_error_bags(): void
    {
        $this->post('/payroll-sync', $this->valid(['enabled' => 'abc']), $this->inertia(['X-Inertia-Error-Bag' => 'payroll']))
            ->assertSessionHasErrors('enabled', null, 'payroll')
            ->assertSessionDoesntHaveErrors('enabled', null, 'autoSync');

        $this->post('/auto-sync', ['enabled' => 'abc', 'minutes' => 30], $this->inertia(['X-Inertia-Error-Bag' => 'autoSync']))
            ->assertSessionHasErrors('enabled', null, 'autoSync')
            ->assertSessionDoesntHaveErrors('enabled', null, 'payroll');
    }

    public function test_errors_reach_the_page_under_the_bag_name(): void
    {
        $this->from('/settings')->post('/payroll-sync', $this->valid(['url' => '']), $this->inertia(['X-Inertia-Error-Bag' => 'payroll']))
            ->assertRedirect('/settings');

        $this->get('/settings', $this->inertia())->assertJsonPath('props.errors.payroll.url', 'Enter the website address.');
    }

    public function test_cards_save_independently(): void
    {
        Setting::put('auto_sync_enabled', '0');
        Setting::put('auto_sync_minutes', '60');
        $this->post('/payroll-sync', $this->valid())->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('auto_sync_enabled'));
        $this->assertSame('60', Setting::get('auto_sync_minutes'));

        $this->post('/auto-sync', ['enabled' => true, 'minutes' => 10])->assertSessionHasNoErrors();
        $this->assertSame(self::URL, Setting::get('push_url'));
        $this->assertSame('5', Setting::get('push_interval'));
    }

    public function test_devices_payroll_props_follow_the_saved_settings(): void
    {
        $this->post('/payroll-sync', ['enabled' => false, 'url' => '', 'username' => ''])->assertSessionHasNoErrors();
        $this->get('/devices')->assertInertia(fn (Assert $page) => $page
            ->where('payroll.enabled', false)->where('payroll.configured', false));

        $this->post('/payroll-sync', $this->valid(['enabled' => false]))->assertSessionHasNoErrors();
        $this->get('/devices')->assertInertia(fn (Assert $page) => $page
            ->where('payroll.enabled', false)->where('payroll.configured', true));
    }

    public function test_connection_test_with_push_off_reports_it_without_http(): void
    {
        Http::fake();
        $this->post('/payroll-sync', ['enabled' => false, 'url' => self::URL, 'username' => 'u'])->assertSessionHasNoErrors();

        $result = app(LogPusher::class)->test();

        $this->assertFalse($result['ok']);
        $this->assertSame('Push to Hier Payroll is turned off.', $result['message']);
        Http::assertNothingSent();
    }

    public function test_whole_number_messages_for_interval_and_auto_sync_minutes(): void
    {
        foreach ([0, 61, 'abc', '7.5'] as $bad) {
            $this->assertSame('Enter a whole number from 1 to 60.', $this->postJson('/payroll-sync', $this->valid(['interval' => $bad]))->json('errors.interval.0'));
        }
        foreach ([4, 1441, 'x', null] as $bad) {
            $this->assertSame('Enter a whole number from 5 to 1440.', $this->postJson('/auto-sync', ['enabled' => true, 'minutes' => $bad])->json('errors.minutes.0'));
        }
    }
}
