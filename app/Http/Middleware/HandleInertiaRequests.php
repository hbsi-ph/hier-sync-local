<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /** The root template loaded on the first page visit. */
    protected $rootView = 'app';

    /**
     * Shared props: flash messages, the app version and (from the parent) validation errors.
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'flash' => Inertia::always(fn () => [
                'ok' => $request->session()->get('ok'),
                'error' => $request->session()->get('error'),
            ]),
            'appVersion' => Inertia::always(fn () => (string) config('app.version')),
        ];
    }
}
