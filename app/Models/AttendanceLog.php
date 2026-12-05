<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AttendanceLog extends Model
{
    protected $guarded = [];

    protected $casts = ['punched_at' => 'datetime'];

    public const VERIFY_MODES = [
        0 => 'Password', 1 => 'Fingerprint', 2 => 'Card', 3 => 'Password', 4 => 'Card',
        5 => 'Fingerprint + Password', 6 => 'Fingerprint + Card', 7 => 'Password + Card',
        8 => 'Fingerprint + Password + Card', 15 => 'Face',
    ];

    public const IN_OUT_MODES = [0 => 'Check in', 1 => 'Check out', 2 => 'Break out', 3 => 'Break in', 4 => 'Overtime in', 5 => 'Overtime out'];

    public function device(): BelongsTo
    {
        return $this->belongsTo(Device::class);
    }

    public function getVerifyLabelAttribute(): string
    {
        return self::VERIFY_MODES[$this->verify_mode] ?? (string) $this->verify_mode;
    }

    public function getInOutLabelAttribute(): string
    {
        return self::IN_OUT_MODES[$this->in_out_mode] ?? 'Mode '.$this->in_out_mode;
    }
}
