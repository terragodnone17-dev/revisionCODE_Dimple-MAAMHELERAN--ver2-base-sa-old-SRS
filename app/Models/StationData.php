<?php

namespace App\Models;

use Illuminate\Support\Facades\DB;

final class StationData
{
    public const KEYS = [
        'Customers' => 'customer_id',
        'Products' => 'product_id',
        'Orders' => 'order_id',
        'Order_Items' => 'order_item_id',
        'Payments' => 'payment_id',
        'Cash_Refunds' => 'refund_id',
        'Customer_Account_Ledger' => 'entry_id',
        'Container_Ledger' => 'container_entry_id',
        'Inventory_Movements' => 'movement_id',
        'Delivery_Riders' => 'rider_id',
        'Delivery_Trips' => 'trip_id',
        'Delivery_Trip_Orders' => 'trip_order_id',
        'Expenses' => 'expense_id',
        'Cash_Closings' => 'closing_id',
        'Audit_Logs' => 'log_id',
        'Backup_History' => 'backup_id',
    ];

    public function snapshot(): array
    {
        $tables = [];
        foreach (self::KEYS as $table => $key) {
            $tables[$table] = DB::table($table)->orderBy($key)->get()->all();
        }

        $sequences = DB::table('sqlite_sequence')->whereIn('name', array_keys($tables))
            ->orderBy('name')->pluck('seq', 'name')->all();

        return [
            'tables' => $tables,
            'sequences' => (object) $sequences,
            'revision' => hash('sha256', json_encode([$tables, $sequences], JSON_THROW_ON_ERROR)),
        ];
    }

    public function audit(string $action, string $entity, string $record, string $reason): void
    {
        DB::table('Audit_Logs')->insert([
            'admin_id' => 1,
            'action_type' => $action,
            'entity_name' => $entity,
            'record_id' => $record,
            'reason' => $reason,
            'created_at' => now()->toISOString(),
        ]);
    }

    public function columns(string $table): array
    {
        return array_column(DB::select('PRAGMA table_info("'.$table.'")'), 'name');
    }

    private function validateAccountEntry(array $row): void
    {
        $order = DB::table('Orders')->where('order_id', $row['order_id'] ?? null)->first();
        abort_unless($order && $order->customer_id && $order->customer_id === ($row['customer_id'] ?? null),
            422, 'Select an order for this customer.');
        $debit = $row['debit_amount'] ?? 0;
        $credit = $row['credit_amount'] ?? 0;
        abort_unless(is_int($debit) && is_int($credit) && $debit >= 0 && $credit >= 0, 422, 'Invalid account amount.');
        $ledger = DB::table('Customer_Account_Ledger')->where('customer_id', $order->customer_id);
        $orderEntries = $ledger->clone()->where('order_id', $order->order_id);
        $balance = (int) $orderEntries->sum('debit_amount') - (int) $orderEntries->sum('credit_amount');
        $type = $row['entry_type'] ?? null;
        if ($type === 'charge') {
            $customer = DB::table('Customers')->where('customer_id', $order->customer_id)->first();
            abort_unless($order->payment_status === 'on_account' && $customer?->is_active && $customer->credit_limit > 0
                && $debit > 0 && $debit === $order->total_amount && $credit === 0 && !$orderEntries->exists(),
                422, 'An approved customer and a matching order charge are required.');
            $outstanding = (int) $ledger->sum('debit_amount') - (int) $ledger->sum('credit_amount');
            abort_if($outstanding + $debit > $customer->credit_limit && !DB::table('Audit_Logs')
                ->where('action_type', 'CREDIT_LIMIT_OVERRIDE')->where('entity_name', 'Orders')
                ->where('record_id', $order->order_number)->whereRaw('length(trim(reason)) > 0')->exists(),
                422, 'Enter a reason to override the credit limit.');
            return;
        }
        abort_unless($debit === 0 && $credit > 0 && $credit <= $balance, 422, 'The credit exceeds the outstanding charge.');
        if ($type === 'cash_collection') {
            abort_unless($order->payment_status === 'on_account', 422, 'The order is ineligible for collection.');
            return;
        }
        abort_unless($type === 'adjustment' && $order->payment_status === 'voided' && $credit === $balance
            && is_string($row['notes'] ?? null) && trim($row['notes']) !== '', 422, 'Document the cancelled order reversal.');
    }

    public function apply(array $change, int $adminId): void
    {
        $table = $change['table'] ?? '';
        abort_unless(is_string($table) && isset(self::KEYS[$table]), 422, 'Unknown station table.');
        $key = self::KEYS[$table];
        $action = $change['action'] ?? '';
        $row = $change['row'] ?? [];
        abort_unless(is_array($row) && !array_diff(array_keys($row), $this->columns($table)), 422, 'Invalid record fields.');
        abort_if($table === 'Audit_Logs' && $action !== 'insert', 422, 'Audit entries are read-only.');
        abort_if(in_array($table, ['Products', 'Customers', 'Orders', 'Order_Items', 'Payments', 'Inventory_Movements', 'Container_Ledger', 'Cash_Closings', 'Cash_Refunds'], true)
            && $action === 'delete', 422, 'This record must be retained for station history.');
        abort_if($table === 'Customer_Account_Ledger' && $action !== 'insert', 422, 'Account history must be retained.');
        abort_if($table === 'Payments' && $action !== 'insert', 422, 'Record a cash correction instead of changing a payment.');
        if ($table === 'Customers' && array_key_exists('credit_limit', $row)) {
            abort_unless(is_int($row['credit_limit']) && $row['credit_limit'] >= 0, 422, 'Enter a valid credit limit.');
        }

        $query = DB::table($table);
        if ($table === 'Products') {
            foreach (['unit_price', 'minimum_stock', 'container_deposit'] as $field) {
                if (array_key_exists($field, $row)) {
                    abort_unless(is_int($row[$field]) && $row[$field] >= 0, 422, 'Price and minimum stock must be non-negative.');
                }
            }
        }
        if ($action === 'insert') {
            abort_unless(isset($row[$key]) && is_int($row[$key]) && $row[$key] > 0, 422, 'Record ID is required.');
            if (in_array($table, ['Audit_Logs', 'Inventory_Movements'], true)) {
                $row['admin_id'] = $adminId;
            }
            if ($table === 'Orders') {
                abort_unless(($row['payment_status'] ?? null) === 'paid_cash' || ($row['payment_status'] ?? null) === 'on_account' ||
                    (($row['payment_status'] ?? null) === 'unpaid_pending_cod' && ($row['order_type'] ?? null) === 'Delivery'),
                    422, 'Select a valid settlement method.');
            }
            if ($table === 'Payments') {
                abort_if(in_array($row['transaction_type'] ?? null, ['container_deposit'], true),
                    422, 'Unverified standalone deposits are disabled.');
                if (($row['transaction_type'] ?? null) === 'account_collection') {
                    $order = DB::table('Orders')->where('order_id', $row['order_id'] ?? null)->first();
                    abort_unless($order?->payment_status === 'on_account' && $order->customer_id === ($row['customer_id'] ?? null)
                        && ($row['amount'] ?? 0) > 0, 422, 'Link the collection to an approved account order.');
                }
                $amount = $row['amount'] ?? null;
                $tendered = $row['cash_tendered'] ?? null;
                $changeDue = $row['change_due'] ?? 0;
                abort_unless(is_int($amount) && is_int($tendered) && is_int($changeDue)
                    && $amount >= 0 && $tendered >= $amount && $changeDue === $tendered - $amount,
                    422, 'Enter valid cash tendered and change amounts.');
            }
            if ($table === 'Order_Items') {
                abort_unless(is_int($row['quantity'] ?? null) && $row['quantity'] > 0,
                    422, 'Order quantity must be a positive whole number.');
                abort_unless(DB::table('Products')->where('product_id', $row['product_id'] ?? 0)->where('is_active', 1)->exists(), 422, 'Select an active product.');
                $price = $row['unit_price_at_sale'] ?? null;
                abort_unless(is_int($price) && $price >= 0 && ($row['line_total'] ?? null) === $price * $row['quantity'],
                    422, 'The order line price or total is invalid.');
                $deposit = $row['deposit_amount'] ?? 0;
                if (($row['swap_type'] ?? null) === 'borrow_deposit') {
                    $product = DB::table('Products')->where('product_id', $row['product_id'])->first();
                    $order = DB::table('Orders')->where('order_id', $row['order_id'] ?? null)->first();
                    abort_unless($product->category === 'Refill' && $product->container_deposit > 0 && $order?->customer_id
                        && $order->payment_status === 'paid_cash' && $deposit === $product->container_deposit * $row['quantity'],
                        422, 'A named customer and the configured cash deposit are required.');
                } else {
                    abort_unless($deposit === 0, 422, 'Only borrowed containers can carry a deposit.');
                }
            }
            if ($table === 'Inventory_Movements') {
                $productId = $row['product_id'] ?? null;
                $quantity = $row['quantity'] ?? null;
                abort_unless(is_int($productId) && is_int($quantity) && $quantity > 0, 422, 'Enter a positive whole stock quantity.');
                abort_unless(is_string($row['reason'] ?? null) && trim($row['reason']) !== '', 422, 'Enter a stock movement reason.');
                if (in_array($row['movement_type'] ?? null, ['production_refill', 'empty_manual_sub'], true)) {
                    $returned = DB::table('Container_Ledger')->whereIn('movement_type', ['swap_1to1', 'return_received'])->sum('qty_returned');
                    $reversed = DB::table('Container_Ledger')->where('movement_type', 'manual_adjustment')->whereNotNull('order_id')->sum('qty_issued');
                    $damaged = DB::table('Container_Ledger')->where('movement_type', 'damaged')->selectRaw('COALESCE(SUM(CASE WHEN qty_returned > 0 THEN qty_returned ELSE 1 END), 0) AS units')->value('units');
                    $added = $query->clone()->whereIn('movement_type', ['empty_return', 'empty_manual_add'])->sum('quantity');
                    $used = $query->clone()->whereIn('movement_type', ['production_refill', 'empty_manual_sub'])->sum('quantity');
                    abort_if($quantity > 45 + $returned + $added - $reversed - $damaged - $used,
                        422, 'There are not enough empty containers for this movement.');
                }
            }
            if ($table === 'Inventory_Movements' &&
                in_array($row['movement_type'] ?? null, ['sale_deduction', 'manual_add', 'manual_subtract', 'damage', 'loss', 'production_refill'], true)) {
                $product = DB::table('Products')->where('product_id', $productId)->first();
                $type = $row['movement_type'];
                $reversal = $type === 'manual_add' && !empty($row['related_order_id']);
                abort_unless($product && ($reversal || ($product->is_active && $product->tracks_stock)),
                    422, 'The stock item is unavailable.');
                abort_if($type === 'production_refill' && $product->category !== 'Refill', 422, 'Select a refill product.');
                $stock = DB::table('Inventory_Movements')->where('product_id', $productId)->selectRaw(
                    "COALESCE(SUM(CASE
                        WHEN movement_type IN ('production_refill', 'initial_stock', 'manual_add', 'customer_return') THEN quantity
                        WHEN movement_type IN ('sale_deduction', 'damage', 'loss', 'manual_subtract') THEN -quantity
                        ELSE 0 END), 0) AS units"
                )->first()->units;
                $delta = in_array($type, ['manual_add', 'production_refill'], true) ? $quantity : -$quantity;
                abort_if($stock + $delta < 0, 422, 'Insufficient stock for '.$product->name.'.');
                $row['previous_qty'] = (int) $stock;
                $row['adjusted_qty'] = $delta;
                $row['new_qty'] = $stock + $delta;
            }
            if ($table === 'Customer_Account_Ledger') {
                $this->validateAccountEntry($row);
            }
            $query->insert($row);
            return;
        }
        if ($action === 'clear') {
            abort(422, 'Station history cannot be cleared.');
        }

        $id = $change['id'] ?? null;
        abort_unless(is_int($id) && $id > 0 && in_array($action, ['update', 'delete'], true), 422, 'Invalid record operation.');
        $query->where($key, $id);
        if ($action === 'delete') {
            $query->delete();
        } else {
            abort_if(isset($row[$key]), 422, 'Record IDs cannot be changed.');
            if ($table === 'Orders') {
                $prior = $query->first();
                abort_unless($prior && !in_array($prior->order_status, ['cancelled', 'voided'], true), 422, 'Order is closed.');
                if ($prior->order_status === 'completed') {
                    abort_unless(($row['order_status'] ?? null) === 'voided', 422, 'Reverse a completed order to correct it.');
                }
                abort_unless(!array_diff(array_keys($row), ['order_status', 'payment_status', 'notes']),
                    422, 'The recorded order amounts and customer are locked.');
            }
            abort_if(in_array($table, ['Order_Items', 'Inventory_Movements', 'Container_Ledger', 'Cash_Refunds'], true),
                422, 'Record an auditable adjustment instead of editing transaction history.');
            $query->update($row);
        }
    }
}
