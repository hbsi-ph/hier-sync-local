<?php

namespace App\Services;

/** Starts a fully detached background process. Faked in tests. */
interface ProcessSpawner
{
    /**
     * @param  list<string>  $command  executable followed by its arguments
     * @param  array<string, string>  $env  extra environment variables for the child
     *
     * @throws \RuntimeException when the process could not be started
     */
    public function spawn(array $command, array $env, string $cwd): void;
}
