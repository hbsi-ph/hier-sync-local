<?php

namespace App\Enums;

enum DeviceAction: string
{
    case SyncLogs = 'sync-logs';
    case SyncUsers = 'sync-users';
    case Test = 'test';
    case SyncTime = 'sync-time';
    case AutoSync = 'auto-sync';

    /**
     * Actions that may be requested through POST /devices/{device}/actions.
     * `auto-sync` is reserved for the scheduled command.
     *
     * @return list<string>
     */
    public static function requestable(): array
    {
        return [self::SyncLogs->value, self::SyncUsers->value, self::Test->value, self::SyncTime->value];
    }
}
