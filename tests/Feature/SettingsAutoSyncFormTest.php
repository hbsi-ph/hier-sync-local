<?php

namespace Tests\Feature;

use App\Models\Setting;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\DeviceTestCase;

class SettingsAutoSyncFormTest extends DeviceTestCase
{
    public function test_settings_page_exposes_the_auto_sync_props(): void
    {
        Setting::put('auto_sync_enabled', '0');
        Setting::put('auto_sync_minutes', '45');

        $this->get('/settings')->assertInertia(fn (Assert $page) => $page
            ->component('Settings/Index')
            ->where('autoSync.enabled', false)
            ->where('autoSync.minutes', 45));
    }

    public function test_false_payload_turns_auto_sync_off(): void
    {
        Setting::put('auto_sync_enabled', '1');

        $this->post('/auto-sync', ['enabled' => '0', 'minutes' => 30])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('auto_sync_enabled'));

        Setting::put('auto_sync_enabled', '1');
        $this->postJson('/auto-sync', ['enabled' => false, 'minutes' => 30])->assertSessionHasNoErrors();
        $this->assertSame('0', Setting::get('auto_sync_enabled'));
    }

    public function test_true_payload_turns_auto_sync_on(): void
    {
        Setting::put('auto_sync_enabled', '0');

        $this->post('/auto-sync', ['enabled' => '1', 'minutes' => 5])->assertSessionHasNoErrors();

        $this->assertSame('1', Setting::get('auto_sync_enabled'));
        $this->assertSame('5', Setting::get('auto_sync_minutes'));
    }

    public function test_errors_use_the_auto_sync_bag_and_flash_text_is_new(): void
    {
        $this->post('/auto-sync', ['enabled' => true, 'minutes' => 4])->assertSessionHasErrors('minutes', null, 'autoSync');
        $this->post('/auto-sync', ['enabled' => true, 'minutes' => 10])
            ->assertSessionHas('ok', 'Device auto-sync settings saved.');
    }
}
