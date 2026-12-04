<?php

namespace App\Services;

use App\Enums\DeviceAction;
use App\Models\Device;
use Illuminate\Support\Facades\DB;

/**
 * Executes one device action synchronously and reports the outcome as status + message.
 * Business logic is unchanged from the former DeviceController; only the result shape is new.
 */
class DeviceActionRunner
{
    public function __construct(private LogSyncer $syncer) {}

    /**
     * @return array{status: string, message: string} status is "ok" or "error"
     *
     * @throws \Throwable when the device cannot be reached or the bridge fails
     */
    public function run(Device $device, DeviceAction $action): array
    {
        return match ($action) {
            DeviceAction::SyncLogs, DeviceAction::AutoSync => $this->syncLogs($device),
            DeviceAction::SyncUsers => $this->withClient($device, fn (ZkemClient $zk) => $this->syncUsers($device, $zk)),
            DeviceAction::Test => $this->withClient($device, fn (ZkemClient $zk) => $this->test($device, $zk)),
            DeviceAction::SyncTime => $this->withClient($device, fn (ZkemClient $zk) => $zk->syncTime()
                ? $this->ok("Device clock set to this PC's time.")
                : $this->error('Device refused the time update.')),
        };
    }

    /** Pull logs through LogSyncer::syncAndRecord(); the status mirrors last_sync_ok. */
    public function syncLogs(Device $device): array
    {
        $result = $this->syncer->syncAndRecord($device);
        $device->refresh();

        return $device->last_sync_ok
            ? $this->ok("Attendance synced: {$result}.")
            : $this->error((string) $device->last_sync_message);
    }

    private function syncUsers(Device $device, ZkemClient $zk): array
    {
        $users = $zk->users();
        DB::transaction(function () use ($users, $device) {
            foreach ($users as $u) {
                $device->users()->updateOrCreate(['enroll_number' => $u['enroll_number']], $u);
            }
        });

        return $this->ok('Users synced: '.count($users).' on device.');
    }

    private function test(Device $device, ZkemClient $zk): array
    {
        $sn = $zk->serialNumber();
        $time = $zk->deviceTime();
        $device->update(['serial_number' => $sn]);

        return $this->ok('Connected. Serial: '.($sn ?? 'n/a').'. Device time: '.($time?->toDateTimeString() ?? 'n/a'));
    }

    private function withClient(Device $device, callable $callback): array
    {
        $zk = app(ZkemClient::class, ['machineNumber' => $device->machine_number])->connect($device->ip, $device->port);
        $result = $callback($zk);
        $zk->disconnect();

        return $result;
    }

    private function ok(string $message): array
    {
        return ['status' => 'ok', 'message' => $message];
    }

    private function error(string $message): array
    {
        return ['status' => 'error', 'message' => $message];
    }
}
