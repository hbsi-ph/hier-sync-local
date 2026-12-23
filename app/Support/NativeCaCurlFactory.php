<?php

namespace App\Support;

use GuzzleHttp\Handler\CurlFactory;
use GuzzleHttp\Handler\CurlFactoryInterface;
use GuzzleHttp\Handler\EasyHandle;
use Psr\Http\Message\RequestInterface;

/**
 * Builds cURL handles that verify server certificates against the operating system's store.
 * The bundled PHP ships no CA file, and Guzzle refuses CURLOPT_SSL_OPTIONS as a request option.
 */
class NativeCaCurlFactory implements CurlFactoryInterface
{
    private CurlFactory $factory;

    public function __construct()
    {
        $this->factory = new CurlFactory(3);
    }

    public function create(RequestInterface $request, array $options): EasyHandle
    {
        $easy = $this->factory->create($request, $options);
        curl_setopt($easy->handle, CURLOPT_SSL_OPTIONS, CURLSSLOPT_NATIVE_CA);

        return $easy;
    }

    public function release(EasyHandle $easy): void
    {
        $this->factory->release($easy);
    }
}
