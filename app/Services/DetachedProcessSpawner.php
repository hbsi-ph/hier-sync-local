<?php

namespace App\Services;

use RuntimeException;

/**
 * Starts a background process that survives the end of the current request.
 *
 * On Windows it uses `start /B` through popen(): cmd.exe returns as soon as the child is launched
 * and the child shares the (hidden) console of the PHP server, so no window appears. proc_open()
 * and Symfony Process are deliberately avoided: PHP waits for / kills the child when the handle is
 * freed at the end of the request.
 */
class DetachedProcessSpawner implements ProcessSpawner
{
    public function spawn(array $command, array $env, string $cwd): void
    {
        if ($command === [] || ! is_dir($cwd)) {
            throw new RuntimeException('Invalid command or working directory.');
        }

        $line = PHP_OS_FAMILY === 'Windows' ? $this->windowsLine($command, $cwd) : $this->posixLine($command, $cwd);

        $previous = [];
        foreach ($env as $name => $value) {
            $previous[$name] = getenv($name);
            putenv("{$name}={$value}");
        }

        try {
            $handle = @popen($line, 'r');
            if ($handle === false) {
                throw new RuntimeException('popen() failed.');
            }
            pclose($handle);
        } finally {
            foreach ($previous as $name => $value) {
                putenv($value === false ? $name : "{$name}={$value}");
            }
        }
    }

    private function windowsLine(array $command, string $cwd): string
    {
        $parts = array_map($this->quoteWindows(...), $command);

        return 'start "" /B /D '.$this->quoteWindows($cwd).' '.implode(' ', $parts).' <NUL >NUL 2>&1';
    }

    private function posixLine(array $command, string $cwd): string
    {
        return 'cd '.escapeshellarg($cwd).' && nohup '.implode(' ', array_map('escapeshellarg', $command)).' </dev/null >/dev/null 2>&1 &';
    }

    /** Arguments come from server-side values only; anything cmd.exe could interpret is refused. */
    private function quoteWindows(string $value): string
    {
        if ($value === '' || preg_match('/["%^&|<>!\r\n]/', $value)) {
            throw new RuntimeException('Refusing to pass an unsafe argument to the shell.');
        }

        return '"'.$value.'"';
    }
}
