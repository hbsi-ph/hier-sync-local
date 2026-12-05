<?php

namespace App\Http\Controllers;

use App\Enums\DeviceAction;
use App\Http\Requests\StartDeviceActionRequest;
use App\Models\Device;
use App\Services\DeviceActionLauncher;
use App\Services\DeviceActionStore;
use App\Services\DeviceSyncLock;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Str;

class DeviceActionController extends Controller
{
    public function store(StartDeviceActionRequest $request, Device $device, DeviceActionStore $actions, DeviceActionLauncher $launcher): JsonResponse
    {
        $action = DeviceAction::from($request->validated('action'));

        // Take the per-device lock before spawning (no 409 race). The child inherits ownership.
        $lock = DeviceSyncLock::for($device->id);
        if (! $lock->get()) {
            // A stale entry frees the lock when looked at; try once more before reporting busy.
            $running = $actions->current($device->id);
            if (! $lock->get()) {
                return response()->json([
                    'message' => 'Another action is already running on this device.',
                    'id' => $running['id'] ?? null,
                ], 409);
            }
        }

        $id = (string) Str::uuid();
        $actions->start($device->id, $action, $id, $lock->owner());

        try {
            $launcher->launch($device, $action, $id, $lock->owner());
        } catch (\Throwable $e) {
            $actions->forget($id, $device->id);
            $lock->release();
            report($e);

            return response()->json(['message' => 'Could not start the action: '.$e->getMessage()], 500);
        }

        return response()->json(['id' => $id, 'status' => 'running'], 202);
    }

    public function show(Device $device, string $id, DeviceActionStore $actions): JsonResponse
    {
        $state = $actions->find($id);
        abort_if($state === null || (int) $state['device_id'] !== $device->id, 404);

        return response()->json(['status' => $state['status'], 'message' => $state['message']]);
    }
}
