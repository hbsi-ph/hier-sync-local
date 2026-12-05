<?php

namespace App\Http\Resources;

use App\Models\Device;
use App\Models\SyncLog;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;

/** @mixin Device */
class DeviceResource extends JsonResource
{
    /** @param  array{id: string, action: string}|null  $runningAction */
    public function __construct(Device $resource, private ?array $runningAction = null, private ?SyncLog $lastPush = null)
    {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'ip' => $this->ip,
            'port' => (int) $this->port,
            'machine_number' => (int) $this->machine_number,
            'serial_number' => $this->serial_number,
            'auto_sync' => (bool) $this->auto_sync,
            'users_count' => (int) $this->users_count,
            'logs_count' => (int) $this->logs_count,
            'last_synced_at' => $this->iso($this->last_synced_at),
            'last_sync_attempt_at' => $this->iso($this->last_sync_attempt_at),
            'last_sync_ok' => $this->last_sync_ok,
            'last_sync_message' => $this->last_sync_message,
            'sync_failures' => (int) $this->sync_failures,
            'last_push' => $this->lastPush ? [
                // sent | failed | not_registered (HTTP 404 "Unknown device."); rows without a reason are plain failures.
                'status' => $this->lastPush->level === 'success' ? 'sent' : ($this->lastPush->reason === 'not_registered' ? 'not_registered' : 'failed'),
                'ok' => $this->lastPush->level === 'success',
                'records' => (int) $this->lastPush->records,
                'message' => $this->lastPush->message,
                'at' => $this->iso($this->lastPush->created_at),
            ] : null,
            'running_action' => $this->runningAction,
        ];
    }

    /** ISO 8601 in the application timezone (Asia/Manila, +08:00). */
    private function iso(?\DateTimeInterface $date): ?string
    {
        return $date ? Carbon::instance($date)->setTimezone(config('app.timezone'))->toIso8601String() : null;
    }
}
