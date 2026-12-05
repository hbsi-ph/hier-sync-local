<?php

namespace App\Support;

/**
 * Helpers for CSV exports that people open in a spreadsheet.
 *
 * Text that comes from devices or servers must not run as a formula, so a cell whose first meaningful character is
 * `=`, `+`, `-` or `@` gets a leading single quote. Full-width look-alikes are not formulas and are left alone.
 */
final class CsvSafe
{
    /** Excel byte-order mark: written once, before the header row. */
    public const BOM = "\xEF\xBB\xBF";

    /** A formula character (or control character) first. */
    private const FORMULA_START = '/^[=+\-@\t\r\n]/';

    /** A formula character after leading whitespace, NUL or a no-break space. */
    private const FORMULA_AFTER_SPACE = '/^[ \t\r\n\0\x{00A0}]*[=+\-@]/u';

    /** Byte-level twin of the rule above: still works when the text is not valid UTF-8 (the /u pattern then fails). */
    private const FORMULA_AFTER_SPACE_BYTES = '/^(?:[ \t\r\n\0]|\xC2\xA0)*[=+\-@]/';

    /** Neutralises a spreadsheet formula in a text cell. Null stays null. */
    public static function cell(?string $value): ?string
    {
        if ($value === null || $value === '') {
            return $value;
        }

        if (preg_match(self::FORMULA_START, $value) === 1
            || preg_match(self::FORMULA_AFTER_SPACE, $value) === 1
            || preg_match(self::FORMULA_AFTER_SPACE_BYTES, $value) === 1) {
            return "'".$value;
        }

        return $value;
    }

    /**
     * Writes one RFC 4180 row. The explicit empty escape character avoids the PHP 8.4 deprecation notice.
     *
     * @param  resource  $out
     * @param  array<int, mixed>  $row
     */
    public static function put($out, array $row): void
    {
        fputcsv($out, $row, ',', '"', '');
    }
}
