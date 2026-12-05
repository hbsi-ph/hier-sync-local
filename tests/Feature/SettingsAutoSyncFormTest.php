<?php

namespace Tests\Feature;

use App\Models\Setting;
use Tests\DeviceTestCase;

class SettingsAutoSyncFormTest extends DeviceTestCase
{
    public function test_settings_form_sends_a_hidden_zero_before_the_checkbox(): void
    {
        $html = $this->get('/settings')->assertOk()->getContent();

        $hiddenAt = strrpos($html, 'name="enabled" value="0"');
        $checkboxAt = strrpos($html, 'type="checkbox" name="enabled" value="1"');

        $this->assertNotFalse($hiddenAt);
        $this->assertNotFalse($checkboxAt);
        $this->assertLessThan($checkboxAt, $hiddenAt);
    }

    public function test_unticked_checkbox_payload_turns_auto_sync_off(): void
    {
        Setting::put('auto_sync_enabled', '1');

        $this->post('/auto-sync', ['enabled' => '0', 'minutes' => 30])->assertSessionHasNoErrors();

        $this->assertSame('0', Setting::get('auto_sync_enabled'));
    }

    public function test_ticked_checkbox_payload_turns_auto_sync_on(): void
    {
        Setting::put('auto_sync_enabled', '0');

        $this->post('/auto-sync', ['enabled' => '1', 'minutes' => 5])->assertSessionHasNoErrors();

        $this->assertSame('1', Setting::get('auto_sync_enabled'));
        $this->assertSame('5', Setting::get('auto_sync_minutes'));
    }
}
