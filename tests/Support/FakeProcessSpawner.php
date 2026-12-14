<?php

namespace Tests\Support;

use App\Services\ProcessSpawner;
use RuntimeException;

class FakeProcessSpawner implements ProcessSpawner
{
    /** @var list<array{command: array, env: array, cwd: string}> */
    public array $spawned = [];

    public ?string $failWith = null;

    public function spawn(array $command, array $env, string $cwd): void
    {
        if ($this->failWith !== null) {
            throw new RuntimeException($this->failWith);
        }
        $this->spawned[] = compact('command', 'env', 'cwd');
    }
}
