<?php

namespace Tests;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Device;
use App\Services\DeviceActionStore;
use App\Services\ProcessSpawner;
use App\Services\SdkEnvironment;
use App\Services\ZkemClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\FakeProcessSpawner;
use Tests\Support\FakeSdkEnvironment;
use Tests\Support\FakeZkemClient;

/** Feature tests with in-memory SQLite and every external seam faked. */
abstract class DeviceTestCase extends TestCase
{
    use RefreshDatabase;

    protected FakeProcessSpawner $spawner;

    protected function setUp(): void
    {
        parent::setUp();

        FakeZkemClient::reset();
        $this->spawner = new FakeProcessSpawner;
        $this->app->instance(ProcessSpawner::class, $this->spawner);
        $this->app->instance(SdkEnvironment::class, new FakeSdkEnvironment);
        $this->app->bind(ZkemClient::class, fn ($app, array $p) => new FakeZkemClient(...$p));
    }

    protected function makeDevice(array $attributes = []): Device
    {
        return Device::create($attributes + [
            'name' => 'Front door',
            'ip' => '192.168.1.201',
            'port' => 4370,
            'machine_number' => 1,
        ]);
    }

    protected function store(): DeviceActionStore
    {
        return app(DeviceActionStore::class);
    }

    /** Request headers of the Inertia client. */
    protected function inertia(array $extra = []): array
    {
        $version = app(HandleInertiaRequests::class)->version(request());

        return array_merge(
            ['X-Inertia' => 'true', 'X-Requested-With' => 'XMLHttpRequest'],
            $version ? ['X-Inertia-Version' => $version] : [],
            $extra,
        );
    }
}
