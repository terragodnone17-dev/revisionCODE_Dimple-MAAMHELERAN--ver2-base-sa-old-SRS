<?php

namespace App\Http\Controllers;

use App\Models\StationData;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use PDO;

final class StationController
{
    public function __construct(private StationData $data)
    {
    }

    private function admin(Request $request): object
    {
        $admin = DB::table('Admin_Account')->where('admin_id', $request->session()->get('station_admin'))
            ->where('is_active', 1)->first();
        abort_unless($admin, 401, 'Sign in as the station administrator.');
        return $admin;
    }

    private function profile(object $admin): array
    {
        return ['admin_id' => $admin->admin_id, 'username' => $admin->username, 'full_name' => $admin->full_name];
    }

    public function session(Request $request)
    {
        $admin = $request->session()->has('station_admin') ? $this->profile($this->admin($request)) : null;
        return response()->json(['user' => $admin])->header('Cache-Control', 'no-store');
    }

    public function login(Request $request)
    {
        $input = $request->validate(['username' => 'required|string|max:100', 'password' => 'required|string|max:255',
            'replacement' => 'nullable|string|min:8|max:72|different:password']);
        $key = 'station-login:'.$request->ip();
        abort_if(RateLimiter::tooManyAttempts($key, 5), 429, 'Too many attempts. Try again in 15 minutes.');
        $admin = DB::table('Admin_Account')->where('username', trim($input['username']))->where('is_active', 1)->first();
        if (!$admin || !Hash::check($input['password'], $admin->password_hash)) {
            RateLimiter::hit($key, 900);
            abort(422, 'Invalid administrator credentials.');
        }

        $defaultPassword = $input['password'] === 'admin123';
        if ($defaultPassword && empty($input['replacement'])) {
            return response()->json(['password_change_required' => true]);
        }
        DB::transaction(function () use ($admin, $input, $defaultPassword) {
            if ($defaultPassword) {
                DB::table('Admin_Account')->where('admin_id', $admin->admin_id)
                    ->update(['password_hash' => Hash::make($input['replacement'])]);
                $this->data->audit('PASSWORD_CHANGE', 'Admin_Account', $admin->username, 'Default password replaced at sign-in.');
            }
            DB::table('Admin_Account')->where('admin_id', $admin->admin_id)->update(['last_login_at' => now()->toISOString()]);
            $this->data->audit('ADMIN_LOGIN', 'Admin_Account', $admin->username, 'Administrator signed in.');
        });
        RateLimiter::clear($key);
        $request->session()->regenerate();
        $request->session()->put('station_admin', $admin->admin_id);
        return response()->json(['user' => $this->profile($admin), 'token' => csrf_token()]);
    }

    public function logout(Request $request)
    {
        $admin = $this->admin($request);
        $this->data->audit('ADMIN_LOGOUT', 'Admin_Account', $admin->username, 'Administrator signed out.');
        $request->session()->invalidate();
        $request->session()->regenerateToken();
        return response()->json(['token' => csrf_token()]);
    }

    public function password(Request $request)
    {
        $admin = $this->admin($request);
        $input = $request->validate(['current' => 'required|string|max:255', 'password' => 'required|string|min:8|max:72']);
        abort_unless(Hash::check($input['current'], $admin->password_hash), 422, 'Current password is incorrect.');
        abort_if($input['password'] === 'admin123', 422, 'Choose a password other than the default.');
        DB::transaction(function () use ($admin, $input) {
            DB::table('Admin_Account')->where('admin_id', $admin->admin_id)->update(['password_hash' => Hash::make($input['password'])]);
            $this->data->audit('PASSWORD_CHANGE', 'Admin_Account', $admin->username, 'Administrator changed password.');
        });
        return response()->json(['saved' => true]);
    }

    public function snapshot(Request $request)
    {
        $this->admin($request);
        return response()->json(DB::transaction(fn () => $this->data->snapshot()))->header('Cache-Control', 'no-store');
    }

    public function changes(Request $request)
    {
        $admin = $this->admin($request);
        $input = $request->validate(['revision' => 'required|string|size:64', 'changes' => 'required|array|min:1|max:5000', 'changes.*' => 'required|array']);
        try {
            return DB::transaction(function () use ($input, $admin) {
                abort_if($this->data->snapshot()['revision'] !== $input['revision'], 409, 'Station data changed. Reopen the form and try again.');
                $accountOrders = [];
                foreach ($input['changes'] as $change) {
                    if (($change['table'] ?? null) === 'Orders' && ($change['action'] ?? null) === 'update'
                        && in_array($change['row']['order_status'] ?? null, ['cancelled', 'voided'], true)) {
                        $order = DB::table('Orders')->where('order_id', $change['id'] ?? 0)->first();
                        $isCompleted = ($order->order_status ?? null) === 'completed';
                        $action = $isCompleted ? 'ORDER_VOID' : 'ORDER_CANCEL';
                        $documented = collect($input['changes'])->contains(fn ($entry) =>
                            ($entry['table'] ?? null) === 'Audit_Logs' && ($entry['action'] ?? null) === 'insert'
                            && ($entry['row']['action_type'] ?? null) === $action
                            && ($entry['row']['entity_name'] ?? null) === 'Orders'
                            && ($entry['row']['record_id'] ?? null) === ($order->order_number ?? null)
                            && is_string($entry['row']['reason'] ?? null) && trim($entry['row']['reason']) !== '');
                        abort_unless($order && !in_array($order->order_status, ['cancelled', 'voided'], true)
                            && $change['row']['order_status'] === ($isCompleted ? 'voided' : 'cancelled')
                            && ($change['row']['payment_status'] ?? null) === 'voided' && $documented,
                            422, 'Record a reason for the order cancellation or completed-order reversal.');
                    }
                    $this->data->apply($change, (int) $admin->admin_id);
                    $row = $change['row'] ?? [];
                    if (($change['table'] === 'Orders' && ($row['payment_status'] ?? null) === 'on_account')
                        || in_array($change['table'], ['Customer_Account_Ledger', 'Payments'], true)) {
                        if (!empty($row['order_id'])) {
                            $accountOrders[$row['order_id']] = true;
                        }
                    }
                }
                foreach (array_keys($accountOrders) as $orderId) {
                    $order = DB::table('Orders')->where('order_id', $orderId)->first();
                    $ledger = DB::table('Customer_Account_Ledger')->where('order_id', $orderId);
                    if ($order?->payment_status === 'on_account') {
                        abort_unless($ledger->clone()->where('entry_type', 'charge')->sum('debit_amount') === $order->total_amount,
                            422, 'Save the full account charge with the order.');
                    }
                    $collections = $ledger->clone()->where('entry_type', 'cash_collection')->sum('credit_amount');
                    $cash = DB::table('Payments')->where('order_id', $orderId)->where('transaction_type', 'account_collection')->sum('amount');
                    abort_unless($collections === $cash, 422, 'Save the account collection and its cash receipt together.');
                }
                return $this->data->snapshot();
            }, 3);
        } catch (QueryException $error) {
            abort(422, 'The operation conflicts with station records or violates a database constraint.');
        }
    }

    public function sqlite(Request $request)
    {
        $this->admin($request);
        $path = tempnam(sys_get_temp_dir(), 'wrms-');
        abort_if($path === false, 500, 'Could not create a temporary backup.');
        try {
            DB::statement('VACUUM INTO ?', [$path]);
            $handle = fopen($path, 'rb');
            abort_if($handle === false, 500, 'Could not read the SQLite backup.');
            $this->data->audit('BACKUP_CREATED', 'Database', 'WRMS.sqlite', 'Administrator exported a SQLite station backup.');
            return response()->streamDownload(function () use ($handle, $path) {
                try {
                    fpassthru($handle);
                } finally {
                    fclose($handle);
                    unlink($path);
                }
            }, 'WRMS.sqlite', ['Content-Type' => 'application/x-sqlite3', 'Cache-Control' => 'no-store']);
        } catch (\Throwable $error) {
            unlink($path);
            $this->data->audit('BACKUP_FAILED', 'Database', 'WRMS.sqlite', 'SQLite export failed.');
            throw $error;
        }
    }

    public function restore(Request $request)
    {
        $this->admin($request);
        try {
            $request->validate(['backup' => 'required|file|max:20480', 'confirmed' => 'accepted']);
            $file = $request->file('backup')->getRealPath();
            $header = file_get_contents($file, false, null, 0, 16);
            if ($header === "SQLite format 3\0") {
                $source = new PDO('sqlite:'.$file, options: [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
                $source->exec('PRAGMA trusted_schema = OFF');
                $source->exec('PRAGMA query_only = ON');
                abort_unless($source->query('PRAGMA integrity_check')->fetchColumn() === 'ok', 422, 'Invalid SQLite backup.');
                $names = $source->query("SELECT name FROM sqlite_master WHERE type = 'table'")->fetchAll(PDO::FETCH_COLUMN);
                $tables = [];
                foreach (StationData::KEYS as $table => $key) {
                    if (in_array($table, $names, true)) {
                        $tables[$table] = $source->query('SELECT * FROM "'.$table.'"')->fetchAll(PDO::FETCH_ASSOC);
                    }
                }
            } else {
                $tables = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR)['tables'] ?? null;
            }

            abort_unless(is_array($tables), 422, 'Invalid station backup.');
            DB::transaction(function () use ($tables) {
                foreach (StationData::KEYS as $table => $key) {
                    $rows = $tables[$table] ?? ($table === 'Cash_Refunds' ? [] : null);
                    abort_unless(is_array($rows) && array_is_list($rows), 422, 'Backup is missing a valid '.$table.' table.');
                    $columns = $this->data->columns($table);
                    foreach ($rows as $record) {
                        abort_unless(is_array($record) && isset($record[$key]) && !array_diff(array_keys($record), $columns),
                            422, 'Backup contains an invalid '.$table.' record.');
                    }
                }
                foreach (array_reverse(array_keys(StationData::KEYS)) as $table) {
                    if ($table !== 'Audit_Logs') {
                        DB::table($table)->delete();
                    }
                }
                foreach (StationData::KEYS as $table => $key) {
                    foreach ($tables[$table] ?? [] as $record) {
                        if ($table === 'Orders') {
                            $record['order_status'] = strtolower($record['order_status'] ?? '');
                            $record['payment_status'] = match ($record['payment_status'] ?? null) {
                                'Paid' => 'paid_cash',
                                'On-Account' => 'on_account',
                                'Pending COD' => 'unpaid_pending_cod',
                                default => $record['payment_status'] ?? null,
                            };
                            if ($record['order_status'] === 'cancelled') {
                                $record['payment_status'] = 'voided';
                            }
                        }
                        if ($table === 'Audit_Logs') {
                            unset($record[$key]);
                            if (DB::table($table)->where($record)->exists()) {
                                continue;
                            }
                        }
                        DB::table($table)->insert($record);
                    }
                }
                $this->data->audit('BACKUP_RESTORED', 'Database', 'ALL', 'Station records restored. Laravel credentials retained.');
            }, 3);
        } catch (\PDOException | \JsonException $error) {
            $this->data->audit('RESTORE_FAILED', 'Database', 'ALL', 'Backup was unreadable or contained invalid records.');
            abort(422, 'Backup could not be read or contains invalid station records.');
        } catch (\Throwable $error) {
            $this->data->audit('RESTORE_FAILED', 'Database', 'ALL', 'Restore did not complete.');
            throw $error;
        }

        return response()->json(['restored' => true]);
    }
}
