<?php

namespace Tests\Unit;

use App\Support\CsvSafe;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class CsvSafeTest extends TestCase
{
    public static function escaped(): array
    {
        return [
            ['=cmd'], ['+1'], ['-1'], ['@x'], ["\tx"], ["\rx"], ["\nx"], ['  =1+1'], ["\t=1"], ["\u{00A0}=1"], ["\0=1"],
            ['='], [" \t\r\n-2"], ['  @SUM(A1)'], ["\u{00A0}\u{00A0}+1"], ["  =1\xFF"], ["\xC2\xA0=1\xFF"],
        ];
    }

    #[DataProvider('escaped')]
    public function test_formula_cells_get_a_leading_quote(string $value): void
    {
        $this->assertSame("'".$value, CsvSafe::cell($value));
    }

    public static function untouched(): array
    {
        return [['a=b'], ['1+1'], [' hello'], ['x@y'], ['plain'], ['12'], ['O-Neil'], ['打刻'], ["\u{FF1D}1"], ['  x=1'], ['']];
    }

    #[DataProvider('untouched')]
    public function test_other_text_is_unchanged(string $value): void
    {
        $this->assertSame($value, CsvSafe::cell($value));
    }

    public function test_null_stays_null_and_invalid_utf8_does_not_throw(): void
    {
        $this->assertNull(CsvSafe::cell(null));
        $this->assertSame("'=\xFF", CsvSafe::cell("=\xFF"));
        $this->assertSame("\xFF=", CsvSafe::cell("\xFF="));
    }

    public function test_put_writes_rfc_4180_rows_without_a_backslash_escape(): void
    {
        $out = fopen('php://memory', 'w+');
        CsvSafe::put($out, ['a,b', 'say "hi"', "two\nlines", 'back\\"slash']);
        rewind($out);

        $this->assertSame("\"a,b\",\"say \"\"hi\"\"\",\"two\nlines\",\"back\\\"\"slash\"\n", stream_get_contents($out));
    }

    public function test_the_bom_is_the_utf8_mark(): void
    {
        $this->assertSame("\xEF\xBB\xBF", CsvSafe::BOM);
    }
}
