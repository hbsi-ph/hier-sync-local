<?php

namespace App\Http\Controllers;

use App\Http\Requests\UserFilterRequest;
use App\Http\Requests\UserUpdateRequest;
use App\Models\Device;
use App\Models\DeviceUser;
use App\Models\SyncLog;
use App\Services\SdkEnvironment;
use App\Services\ZkemClient;
use Illuminate\Http\RedirectResponse;
use Inertia\Inertia;
use Inertia\Response;

class UserController extends Controller
{
    private const PER_PAGE = 50;

    public function index(UserFilterRequest $request, SdkEnvironment $sdk): Response|RedirectResponse
    {
        $filters = $request->filters();

        // An unusable `page` (junk, zero, negative, array) goes to page 1 without an error.
        $raw = $request->query('page');
        if ($raw !== null && (! is_string($raw) || ! ctype_digit($raw) || (int) $raw < 1)) {
            return redirect(UserFilterRequest::urlFor($filters));
        }

        // A huge number is capped so it clamps to the last page instead of overflowing the offset.
        $page = $raw === null ? 1 : (strlen($raw) > 9 ? 999999999 : (int) $raw);
        $paginator = $request->apply(DeviceUser::with('device:id,name'))
            ->paginate(self::PER_PAGE, ['*'], 'page', $page);

        // A page past the end goes to the last page (page 1 when there is nothing).
        if ($paginator->currentPage() > $paginator->lastPage()) {
            return redirect(UserFilterRequest::urlFor($filters, $paginator->lastPage()));
        }

        $current = $paginator->currentPage();
        $last = $paginator->lastPage();

        return Inertia::render('Users/Index', [
            'users' => fn () => [
                'data' => $paginator->getCollection()->map(fn (DeviceUser $u) => [
                    'id' => $u->id,
                    'enroll_number' => $u->enroll_number,
                    'name' => $u->name,
                    'display_name' => $u->display_name !== null && $u->display_name !== '' ? $u->display_name : null,
                    'shown_name' => $u->shown_name,
                    'card_number' => $u->card_number !== null && $u->card_number !== '' ? $u->card_number : null,
                    'enabled' => (bool) $u->enabled,
                    'device_id' => $u->device_id,
                    'device_name' => $u->device?->name,
                ])->values()->all(),
                'current_page' => $current,
                'last_page' => $last,
                'per_page' => self::PER_PAGE,
                'total' => $paginator->total(),
                'prev_url' => $current > 1 ? UserFilterRequest::urlFor($filters, $current - 1) : null,
                'next_url' => $current < $last ? UserFilterRequest::urlFor($filters, $current + 1) : null,
            ],
            'filters' => fn () => $filters,
            'options' => fn () => [
                'devices' => Device::orderBy('name')->get(['id', 'name'])->map(fn (Device $d) => ['id' => $d->id, 'name' => $d->name])->all(),
            ],
            'problem' => fn () => $sdk->problem(),
            'sdkRegistered' => fn () => $sdk->registered(),
        ]);
    }

    /** Push the edited card number / name to the device, then mirror it locally. */
    public function update(UserUpdateRequest $request, DeviceUser $user): RedirectResponse
    {
        // Validation (including the duplicate-card check) has already passed: no device call happens before it.
        $card = $request->card();
        $asked = $request->fullName();
        $enabled = $request->enabled();

        try {
            $device = $user->device;
            $zk = app(ZkemClient::class, ['machineNumber' => $device->machine_number])->connect($device->ip, $device->port);
            // The terminal gets at most 24 characters; older models keep fewer (8), and tell us what they kept.
            $saved = $zk->setUser($user->enroll_number, $card, $asked === null ? null : mb_substr($asked, 0, 24), $enabled);
            $zk->disconnect();
        } catch (\Throwable $e) {
            return back()->with('error', $e->getMessage());
        }

        try {
            $wasEnabled = (bool) $user->enabled;
            $deviceName = $saved['name'] !== '' ? $saved['name'] : $user->name;
            $user->update([
                'name' => $deviceName,
                // Keep the full name here when the device stored a shorter one, so a pull doesn't undo it.
                'display_name' => $asked !== null && $asked !== $deviceName ? $asked : null,
                'card_number' => $saved['card_number'] !== '' ? $saved['card_number'] : null,
                'enabled' => $saved['enabled'] ?? $enabled ?? $wasEnabled,
            ]);
        } catch (\Throwable) {
            return back()->with('error', 'Saved to the device, but this app could not update its copy. Pull users to refresh.');
        }

        if ($user->enabled !== $wasEnabled) {
            SyncLog::record('settings', 'info', 'User #'.$user->enroll_number.' '.($user->enabled ? 'enabled' : 'disabled').' on the device.', $device);
        }

        if ($user->display_name !== null) {
            SyncLog::record('settings', 'info', "Device stores '{$deviceName}' for #{$user->enroll_number}; full name '{$asked}' is kept in this app.", $device);

            return back()->with('ok', "Updated #{$user->enroll_number}. The device stores \"{$deviceName}\"; the full name is kept in this app.");
        }

        return back()->with('ok', "Updated #{$user->enroll_number} on {$device->name}.");
    }
}
