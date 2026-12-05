<?php

namespace App\Providers;

use App\Services\DetachedProcessSpawner;
use App\Services\ProcessSpawner;
use App\Services\SdkEnvironment;
use App\Services\ZkemClient;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // Seams so tests can fake the bridge, the SDK checks and process spawning.
        $this->app->bind(ZkemClient::class, fn ($app, array $parameters) => new ZkemClient(...$parameters));
        $this->app->singleton(SdkEnvironment::class);
        $this->app->bind(ProcessSpawner::class, DetachedProcessSpawner::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        //
    }
}
