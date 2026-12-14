<?php

namespace App\Console\Commands;

use App\Enums\DeviceAction;
use App\Models\Device;
use App\Services\DeviceActionLauncher;
use App\Services\DeviceActionRunner;
use App\Services\DeviceActionStore;
use App\Services\DeviceSyncLock;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class RunDeviceAction extends Command
{
    protected $signature = 'devices:run {device : Device id} {action : sync-logs|sync-users|test|sync-time} {id : Action id (uuid)}';

    protected $description = 'Run one device action in the background (started by POST /devices/{device}/actions)';

    protected $hidden = true;

    public function handle(DeviceActionRunner $runner, DeviceActionStore $actions): int
    {
        $deviceId = (string) $this->argument('device');
        $action = DeviceAction::tryFrom((string) $this->argument('action'));
        $id = (string) $this->argument('id');

        if (! ctype_digit($deviceId) || $action === null || $action === DeviceAction::AutoSync || ! Str::isUuid($id)) {
            $this->error('Invalid arguments.');

            return self::FAILURE;
        }
        $deviceId = (int) $deviceId;

        // The controller hands over the lock it acquired; a manual CLI run takes its own.
        $owner = getenv(DeviceActionLauncher::OWNER_ENV) ?: null;
        $lock = DeviceSyncLock::for($deviceId, $owner);
        if ($owner === null && ! $lock->get()) {
            $this->error('Another action is already running on this device.');

            return self::FAILURE;
        }

        try {
            if ($actions->find($id) === null) {
                $actions->start($deviceId, $action, $id, $lock->owner());
            }

            $device = Device::find($deviceId);
            if ($device === null) {
                $actions->finish($id, 'error', 'Device no longer exists.');

                return self::FAILURE;
            }

            try {
                $result = $runner->run($device, $action);
            } catch (\Throwable $e) {
                Log::warning('Device action failed', ['device_id' => $deviceId, 'action' => $action->value, 'error' => $e->getMessage()]);
                $result = ['status' => 'error', 'message' => $e->getMessage()];
            }

            // First final status wins: a late child does not overwrite a timeout error.
            $actions->finish($id, $result['status'], $result['message']);
        } finally {
            // Owner-checked: does nothing if the lock now belongs to someone else.
            $lock->release();
        }

        return self::SUCCESS;
    }
}
