<?php

namespace Tests\Feature;

use App\Models\Device;
use App\Models\DeviceUser;
use App\Models\SyncLog;
use App\Services\SdkEnvironment;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\DeviceTestCase;
use Tests\Support\FakeSdkEnvironment;
use Tests\Support\FakeZkemClient;

class UsersPageTest extends DeviceTestCase
{
    private function person(Device $device, string $enroll, array $over = []): DeviceUser
    {
        return DeviceUser::create($over + [
            'device_id' => $device->id, 'enroll_number' => $enroll, 'name' => "User {$enroll}", 'enabled' => true,
        ]);
    }

    private function props(string $url = '/users'): array
    {
        return $this->get($url)->assertOk()->viewData('page')['props'];
    }

    /** @return array<int, string> */
    private function enrolls(string $url): array
    {
        return array_column($this->props($url)['users']['data'], 'enroll_number');
    }

    public function test_renders_the_inertia_page_with_the_documented_props(): void
    {
        $device = $this->makeDevice(['name' => 'Door']);
        $user = $this->person($device, '7', ['name' => 'LACAMBRA', 'display_name' => 'LACAMBRA, jhon', 'card_number' => '123', 'enabled' => false]);

        $this->get('/users')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Users/Index')
            ->has('flash')
            ->has('appVersion')
            ->where('users.data.0', [
                'id' => $user->id, 'enroll_number' => '7', 'name' => 'LACAMBRA', 'display_name' => 'LACAMBRA, jhon',
                'shown_name' => 'LACAMBRA, jhon', 'card_number' => '123', 'enabled' => false,
                'device_id' => $device->id, 'device_name' => 'Door',
            ])
            ->where('users.current_page', 1)
            ->where('users.last_page', 1)
            ->where('users.per_page', 50)
            ->where('users.total', 1)
            ->where('users.prev_url', null)
            ->where('users.next_url', null)
            ->where('filters', ['device_id' => null, 'q' => null])
            ->where('options.devices', [['id' => $device->id, 'name' => 'Door']])
            ->where('problem', null)
            ->where('sdkRegistered', true));

        $keys = array_keys($this->props());
        sort($keys);
        $this->assertSame(['appVersion', 'errors', 'filters', 'flash', 'options', 'problem', 'sdkRegistered', 'users'], $keys);
    }

    public function test_shown_name_and_empty_values(): void
    {
        $device = $this->makeDevice();
        $this->person($device, '1', ['name' => 'Device name', 'display_name' => null]);
        $this->person($device, '2', ['name' => 'Device name', 'display_name' => '', 'card_number' => '']);
        $this->person($device, '3', ['name' => null, 'display_name' => null]);

        $rows = $this->props()['users']['data'];

        $this->assertSame(['Device name', null, null], [$rows[0]['shown_name'], $rows[0]['display_name'], $rows[0]['card_number']]);
        $this->assertSame(['Device name', null, null], [$rows[1]['shown_name'], $rows[1]['display_name'], $rows[1]['card_number']]);
        $this->assertSame(['', null, null], [$rows[2]['shown_name'], $rows[2]['name'], $rows[2]['display_name']]);
    }

    public function test_problem_and_sdk_registered_come_from_the_environment(): void
    {
        $this->app->instance(SdkEnvironment::class, new FakeSdkEnvironment('SDK problem (fake)', false));

        $props = $this->props();

        $this->assertSame('SDK problem (fake)', $props['problem']);
        $this->assertFalse($props['sdkRegistered']);
    }

    public function test_orders_by_device_then_numeric_enroll_then_id(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        foreach (['2', '10', '1'] as $n) {
            $this->person($b, $n);
        }
        foreach (['2', '10', 'B', '1', 'A1'] as $n) {
            $this->person($a, $n);
        }

        $rows = $this->props()['users']['data'];

        $this->assertSame(
            ['A:B', 'A:A1', 'A:1', 'A:2', 'A:10', 'B:1', 'B:2', 'B:10'],
            array_map(fn ($r) => ($r['device_id'] === $a->id ? 'A' : 'B').':'.$r['enroll_number'], $rows),
        );
    }

    public function test_paging_is_stable_when_enroll_numbers_tie(): void
    {
        $device = $this->makeDevice();
        foreach (range(1, 120) as $i) {
            $this->person($device, "X{$i}");
        }

        $ids = [];
        foreach ([1, 2, 3] as $page) {
            $users = $this->props("/users?page={$page}")['users'];
            $this->assertSame(120, $users['total']);
            $ids = array_merge($ids, array_column($users['data'], 'id'));
        }

        $this->assertCount(120, $ids);
        $this->assertCount(120, array_unique($ids));
        $this->assertSame([50, 50, 20], array_map(fn ($p) => count($this->props("/users?page={$p}")['users']['data']), [1, 2, 3]));
    }

    public function test_query_count_does_not_grow_with_rows(): void
    {
        $device = $this->makeDevice();
        $other = $this->makeDevice(['name' => 'Other']);
        foreach (range(1, 20) as $i) {
            $this->person($i % 2 ? $device : $other, (string) $i);
        }

        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->get('/users')->assertOk();
        $selects = collect(DB::getQueryLog())->filter(fn ($q) => str_starts_with($q['query'], 'select'))->count();
        DB::disableQueryLog();

        // users page, count, devices of the page, device options.
        $this->assertLessThanOrEqual(6, $selects);
    }

    public function test_options_lists_devices_by_name(): void
    {
        $z = $this->makeDevice(['name' => 'Zeta']);
        $a = $this->makeDevice(['name' => 'Alpha']);

        $this->assertSame([['id' => $a->id, 'name' => 'Alpha'], ['id' => $z->id, 'name' => 'Zeta']], $this->props()['options']['devices']);
    }

    public function test_device_filter_normalises_the_echoed_value(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->person($a, '1');
        $this->person($b, '2');

        $this->assertSame(['2'], $this->enrolls("/users?device_id={$b->id}"));
        $this->assertSame("{$b->id}", $this->props("/users?device_id=0{$b->id}")['filters']['device_id']);
    }

    public function test_search_matches_every_field(): void
    {
        $d = $this->makeDevice();
        $this->person($d, '1', ['name' => 'Zed Alpha']);
        $this->person($d, '2', ['name' => 'Dev', 'display_name' => 'Full Bravo']);
        $this->person($d, '3', ['name' => 'Plain', 'card_number' => '5551212']);
        $this->person($d, '424242', ['name' => 'Plain']);

        $this->assertSame(['1'], $this->enrolls('/users?q=alpha'));
        $this->assertSame(['2'], $this->enrolls('/users?q=bravo'));
        $this->assertSame(['3'], $this->enrolls('/users?q=55512'));
        $this->assertSame(['424242'], $this->enrolls('/users?q=4242'));
    }

    public function test_search_treats_percent_underscore_and_backslash_literally(): void
    {
        $d = $this->makeDevice();
        $this->person($d, '1', ['name' => '100% Joy']);
        $this->person($d, '2', ['name' => 'Joyce']);
        $this->person($d, '3', ['name' => 'a_b']);
        $this->person($d, '4', ['name' => 'axb']);
        $this->person($d, '5', ['name' => 'a\\b']);
        $this->person($d, '6', ['name' => 'x\\%y']);

        $this->assertSame(['1', '6'], $this->enrolls('/users?q=%25'));
        $this->assertSame(['3'], $this->enrolls('/users?q=a_b'));
        $this->assertSame(['5', '6'], $this->enrolls('/users?q='.urlencode('\\')));
        $this->assertSame(['5'], $this->enrolls('/users?q='.urlencode('a\\b')));
        $this->assertSame(['6'], $this->enrolls('/users?q='.urlencode('\\%')));
        $this->assertSame([], $this->enrolls('/users?q='.urlencode('\\_')));
        $this->assertSame([], $this->enrolls('/users?q='.urlencode('%_\\')));
        $this->assertSame([], $this->enrolls('/users?q='.urlencode("' OR 1=1--")));
        $this->assertSame([], $this->enrolls('/users?q='.urlencode('"')));
    }

    public function test_a_search_of_zero_is_applied_literally(): void
    {
        $d = $this->makeDevice();
        foreach (['1', '10', '2'] as $n) {
            $this->person($d, $n, ['name' => "P$n"]);
        }
        $this->person($d, '50', ['name' => 'Zero', 'card_number' => '900']);
        $this->person($d, '51', ['name' => 'Dot', 'card_number' => '1', 'display_name' => 'v0.5x']);
        $this->person($d, '52', ['name' => 'Dd', 'display_name' => 'a00b']);

        $this->assertSame('"0"', json_encode($this->props('/users?q=0')['filters']['q']));
        $this->assertSame(['10', '50', '51', '52'], $this->enrolls('/users?q=0'));
        $this->assertSame(['50', '52'], $this->enrolls('/users?q=00'));
        $this->assertSame(['51'], $this->enrolls('/users?q=0.5'));
        $this->assertSame(['50'], $this->enrolls('/users?q=900'));
        $this->assertSame(['10', '50', '51', '52'], $this->enrolls("/users?device_id={$d->id}&q=0"));
    }

    public function test_search_is_trimmed_and_blank_is_absent(): void
    {
        $d = $this->makeDevice();
        $this->person($d, '1', ['name' => 'Jane']);
        $this->person($d, '2', ['name' => 'Other']);

        $this->assertSame(['1', '2'], $this->enrolls('/users?q=%20'));
        $this->assertNull($this->props('/users?q=%20')['filters']['q']);
        $this->assertSame(['1'], $this->enrolls('/users?q=%20%20jane%20%20'));
        $this->assertSame('jane', $this->props('/users?q=%20%20jane%20%20')['filters']['q']);
    }

    public function test_search_length_is_counted_in_characters_after_trim(): void
    {
        $this->makeDevice();

        $this->get('/users?q='.str_repeat('a', 100))->assertOk();
        $this->get('/users?q='.urlencode(str_repeat('é', 100)))->assertOk();
        $this->get('/users?q='.urlencode('  '.str_repeat('a', 100).'  '))->assertOk();
        $this->get('/users?q='.str_repeat('a', 101))->assertRedirect('/users');
        $this->get('/users?q='.urlencode(str_repeat('é', 101)))->assertRedirect('/users');
    }

    public function test_filters_combine_with_and(): void
    {
        $a = $this->makeDevice(['name' => 'A']);
        $b = $this->makeDevice(['name' => 'B']);
        $this->person($a, '1', ['name' => 'Jane']);
        $this->person($b, '2', ['name' => 'Jane']);
        $this->person($a, '3', ['name' => 'Bob']);

        $this->assertSame(['1'], $this->enrolls("/users?device_id={$a->id}&q=jane"));
    }

    public function test_pagination_links_are_relative_whitelisted_and_encoded(): void
    {
        $d = $this->makeDevice();
        foreach (range(1, 120) as $i) {
            $this->person($d, (string) $i, ['name' => "50% & #{$i} é"]);
        }
        $q = urlencode('% & #');

        $page2 = $this->props("/users?device_id={$d->id}&q={$q}&foo=bar&per_page=500&page=2")['users'];

        $this->assertCount(50, $page2['data']);
        $this->assertSame("/users?device_id={$d->id}&q=%25+%26+%23", $page2['prev_url']);
        $this->assertSame("/users?page=3&device_id={$d->id}&q=%25+%26+%23", $page2['next_url']);
        $this->assertStringNotContainsString('foo', $page2['next_url']);
        $this->assertStringNotContainsString('per_page', $page2['next_url']);
    }

    public function test_page_beyond_the_end_or_unusable_redirects_without_error(): void
    {
        $d = $this->makeDevice();
        foreach (range(1, 120) as $i) {
            $this->person($d, (string) $i);
        }

        $this->get("/users?page=999&device_id={$d->id}")->assertRedirect("/users?page=3&device_id={$d->id}");
        $this->get('/users?page=99999999999999999999')->assertRedirect('/users?page=3');
        foreach (['0', '-1', '-3', 'abc', '1.5'] as $bad) {
            $this->get("/users?page={$bad}&q=User")->assertRedirect('/users?q=User');
        }
        $this->get('/users?page[]=1')->assertRedirect('/users');
    }

    public function test_page_beyond_an_empty_result_goes_to_page_one(): void
    {
        $this->makeDevice();

        $this->get('/users?page=5')->assertRedirect('/users');
    }

    /** @return array<string, array{string, string, ?string}> */
    public static function invalidFilters(): array
    {
        return [
            'device abc' => ['device_id=abc', '/users', 'device_id'],
            'device zero' => ['device_id=0', '/users', 'device_id'],
            'device negative' => ['device_id=-1', '/users', 'device_id'],
            'device decimal' => ['device_id=1.5', '/users', 'device_id'],
            'device unknown' => ['device_id=999999', '/users', 'device_id'],
            'device huge' => ['device_id=99999999999999999999', '/users', 'device_id'],
            'device array' => ['device_id[]=1', '/users', 'device_id'],
            'device assoc array' => ['device_id[a]=1', '/users', 'device_id'],
            'q array' => ['q[]=x', '/users', 'q'],
            'q assoc array' => ['q[a]=b', '/users', 'q'],
            'q too long' => ['q='.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'aaaaaaaaaa'.'a', '/users', 'q'],
            'q 10k' => ['q='.'bbbbbbbbbb'.str_repeat('b', 9990), '/users', 'q'],
            'q script array' => ['q[]=%3Cscript%3E', '/users', 'q'],
            'bad device keeps q' => ['device_id=abc&q=jane', '/users?q=jane', 'device_id'],
            'bad q keeps device' => ['q[]=x&device_id=DEVICE', '/users?device_id=DEVICE', 'q'],
            'bad both and junk page' => ['device_id=abc&q[]=x&page=3', '/users', 'device_id'],
        ];
    }

    #[DataProvider('invalidFilters')]
    public function test_invalid_filters_redirect_once_with_friendly_errors_in_the_filters_bag(string $query, string $target, string $field): void
    {
        $device = $this->makeDevice();
        $query = str_replace('DEVICE', (string) $device->id, $query);
        $target = str_replace('DEVICE', (string) $device->id, $target);

        $response = $this->get("/users?{$query}")->assertRedirect($target);
        $location = parse_url($response->headers->get('Location'));
        $this->assertSame('/users', $location['path']);

        $response->assertSessionHasErrors(
            [$field => $field === 'q' ? 'Search text can be up to 100 characters.' : 'Choose a device from the list.'],
            null,
            'filters',
        );

        // One hop: the target loads cleanly and no raw bad value is echoed.
        $page = $this->get($target)->assertOk();
        $this->assertStringNotContainsString('<script>', $page->getContent());
        $this->assertStringNotContainsString('script', json_encode($page->viewData('page')['props']['filters']));
    }

    public function test_the_errors_reach_the_page_nested_under_the_filters_bag(): void
    {
        $this->makeDevice();

        $this->followingRedirects()->get('/users?device_id=abc&q=jane')->assertInertia(fn (Assert $page) => $page
            ->component('Users/Index')
            ->where('errors.filters.device_id', 'Choose a device from the list.')
            ->where('filters', ['device_id' => null, 'q' => 'jane']));
    }

    public function test_redirect_never_uses_the_referer_and_unknown_params_are_ignored(): void
    {
        $this->makeDevice();

        $this->withHeader('Referer', 'https://evil.example/x')->get('/users?device_id=abc')->assertRedirect('/users');
        $this->get('/users?foo=bar&type=x&per_page=500')->assertOk();
    }

    public function test_a_deleted_device_bookmark_is_a_filter_error(): void
    {
        $device = $this->makeDevice();
        $old = $device->id;
        $device->delete();
        $this->makeDevice(['name' => 'New']);

        $this->get("/users?device_id={$old}&q=jane")->assertRedirect('/users?q=jane');
    }

    public function test_a_get_never_writes_or_touches_the_device(): void
    {
        $d = $this->makeDevice();
        $this->person($d, '1');

        foreach (['/users', '/users?q=x', '/users?device_id=abc', "/users?device_id={$d->id}&page=9"] as $url) {
            $this->get($url);
        }

        $this->assertSame(0, FakeZkemClient::$connects);
        $this->assertSame(0, SyncLog::count());
    }

    public function test_only_put_reaches_update_and_other_methods_are_refused(): void
    {
        $d = $this->makeDevice();
        $user = $this->person($d, '1');

        $this->post("/users/{$user->id}")->assertStatus(405);
        $this->patch("/users/{$user->id}")->assertStatus(405);
        $this->get("/users/{$user->id}")->assertStatus(405);
        $this->assertSame(0, FakeZkemClient::$connects);
    }

    public function test_partial_reload_returns_only_the_requested_props(): void
    {
        $d = $this->makeDevice();
        $this->person($d, '1');

        $this->get('/users', $this->inertia(['X-Inertia-Partial-Component' => 'Users/Index', 'X-Inertia-Partial-Data' => 'options']))
            ->assertOk()
            ->assertJsonPath('props.options.devices.0.id', $d->id)
            ->assertJsonMissingPath('props.users');
    }
}
