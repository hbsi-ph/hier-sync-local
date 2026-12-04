<?php

namespace App\Services;

use App\Enums\DeviceAction;
use App\Models\Device;
use RuntimeException;

/** Builds the `artisan devices:run` command line (same PHP and ini as electron/main.js) and spawns it. */
class DeviceActionLauncher
{
    /** Environment variable that hands the device lock owner token to the child. */
    public const OWNER_ENV = 'DEVICE_ACTION_LOCK_OWNER';

    public function __construct(private ProcessSpawner $spawner) {}

    /** @throws RuntimeException */
    public function launch(Device $device, DeviceAction $action, string $id, string $lockOwner): void
    {
        $php = $this->phpBinary();

        $this->spawner->spawn([
            $php,
            '-c', base_path('desktop/php.ini'),
            '-d', 'extension_dir='.dirname($php).DIRECTORY_SEPARATOR.'ext',
            'artisan', 'devices:run', (string) $device->id, $action->value, $id,
        ], [self::OWNER_ENV => $lockOwner], base_path());
    }

    /** The php.exe running this request. php-win.exe (stripped from the package) is mapped to php.exe. */
    public function phpBinary(): string
    {
        $binary = PHP_BINARY;
        $name = strtolower(basename($binary));
        if (in_array($name, ['php-win.exe', 'php-cgi.exe'], true)) {
            $binary = dirname($binary).DIRECTORY_SEPARATOR.'php.exe';
        }

        if (! is_file($binary)) {
            throw new RuntimeException('PHP executable not found.');
        }

        return $binary;
    }
}
