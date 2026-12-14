<?php

namespace App\Services;

/** Container seam around the SDK environment checks so tests never run `reg query` or UAC. */
class SdkEnvironment
{
    private ?bool $registered = null;

    public function registered(): bool
    {
        return $this->registered ??= ZkemClient::sdkRegistered();
    }

    public function problem(): ?string
    {
        return ZkemClient::environmentProblem($this->registered());
    }

    /** @throws \RuntimeException */
    public function register(): void
    {
        ZkemClient::registerSdk();
        $this->registered = null;
    }
}
