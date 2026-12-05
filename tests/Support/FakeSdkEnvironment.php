<?php

namespace Tests\Support;

use App\Services\SdkEnvironment;
use RuntimeException;

class FakeSdkEnvironment extends SdkEnvironment
{
    public function __construct(public ?string $problem = null, public bool $isRegistered = true, public ?string $registerError = null) {}

    public function registered(): bool
    {
        return $this->isRegistered;
    }

    public function problem(): ?string
    {
        return $this->problem;
    }

    public function register(): void
    {
        if ($this->registerError !== null) {
            throw new RuntimeException($this->registerError);
        }
        $this->isRegistered = true;
    }
}
