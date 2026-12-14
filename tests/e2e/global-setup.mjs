import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { APP_ENV, SCRATCH_DB, SCRATCH_DIR } from '../../playwright.config.mjs';

// Builds a fresh scratch SQLite database (OS temp folder, never the app's real database) and seeds three devices:
//  - Main entrance: healthy, last push ok
//  - Warehouse gate (long name): failed sync with a 240 character message, 3 failures in a row, failed push with a long message
//  - Back office: never synced, auto sync off, no serial, last push refused as not registered (404 Unknown device)
export default function globalSetup() {
    if (!SCRATCH_DB.startsWith(SCRATCH_DIR)) throw new Error('Refusing to use a database outside the scratch folder');
    fs.mkdirSync(SCRATCH_DIR, { recursive: true });
    fs.rmSync(SCRATCH_DB, { force: true });
    fs.writeFileSync(SCRATCH_DB, '');

    const env = { ...process.env, ...APP_ENV };
    const artisan = (...args) => execFileSync('php', ['artisan', ...args], { env, stdio: 'pipe', cwd: process.cwd() });

    artisan('migrate', '--force', '--no-interaction');

    const seed = [
        "use Illuminate\\Support\\Facades\\DB;",
        "$n = now();",
        "$a = DB::table('devices')->insertGetId(['name'=>'Main entrance','ip'=>'192.168.1.201','port'=>4370,'machine_number'=>1,'serial_number'=>'CJDE204860123','auto_sync'=>1,'sync_failures'=>0,'last_synced_at'=>$n->copy()->subMinutes(5),'last_sync_attempt_at'=>$n->copy()->subMinutes(5),'last_sync_ok'=>1,'created_at'=>$n,'updated_at'=>$n]);",
        "$b = DB::table('devices')->insertGetId(['name'=>'Warehouse gate with a deliberately long device name for wrapping checks','ip'=>'device-02.office.example.local','port'=>4370,'machine_number'=>2,'serial_number'=>null,'auto_sync'=>1,'sync_failures'=>3,'last_synced_at'=>$n->copy()->subHours(3),'last_sync_attempt_at'=>$n->copy()->subMinutes(12),'last_sync_ok'=>0,'last_sync_message'=>str_repeat('Connection timed out while reading attendance records. ', 4),'created_at'=>$n,'updated_at'=>$n]);",
        "$c = DB::table('devices')->insertGetId(['name'=>'Back office','ip'=>'192.168.1.230','port'=>4370,'machine_number'=>3,'serial_number'=>null,'auto_sync'=>0,'sync_failures'=>0,'created_at'=>$n,'updated_at'=>$n]);",
        "DB::table('sync_logs')->insert(['type'=>'push','level'=>'success','device_id'=>$a,'device_name'=>'Main entrance','message'=>'Pushed 37 records.','records'=>37,'created_at'=>$n->copy()->subMinutes(20)]);",
        "DB::table('sync_logs')->insert(['type'=>'push','level'=>'error','device_id'=>$b,'device_name'=>'Warehouse gate','message'=>str_repeat('Payroll rejected the batch because the employee code was not found. ', 3),'records'=>0,'created_at'=>$n->copy()->subMinutes(45)]);",
        "DB::table('sync_logs')->insert(['type'=>'push','level'=>'error','reason'=>'not_registered','device_id'=>$c,'device_name'=>'Back office','message'=>'Unknown device.','records'=>0,'created_at'=>$n->copy()->subHours(2)]);",
        "DB::table('settings')->insert([['key'=>'auto_sync_enabled','value'=>'1'],['key'=>'auto_sync_minutes','value'=>'90'],['key'=>'push_enabled','value'=>'1'],['key'=>'push_url','value'=>'https://payroll.example.test'],['key'=>'push_username','value'=>'sync-user']]);",
    ].join(' ');
    artisan('tinker', '--no-interaction', `--execute=${seed}`);
}
