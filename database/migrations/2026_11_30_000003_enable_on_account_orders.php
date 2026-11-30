<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration {
    public $withinTransaction = false;

    public function up(): void
    {
        DB::statement('PRAGMA foreign_keys = OFF');
        try {
            DB::transaction(function () {
                DB::statement("ALTER TABLE Products ADD COLUMN container_deposit INTEGER NOT NULL DEFAULT 0 CHECK(typeof(container_deposit) = 'integer' AND container_deposit >= 0)");
                $definition = DB::selectOne("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'Orders'")->sql;
                $definition = preg_replace('/^CREATE TABLE (?:IF NOT EXISTS )?"?Orders"?/i', 'CREATE TABLE Orders_with_credit', $definition);
                $definition = preg_replace('/CHECK\(payment_status IN \([^)]*\)\)/', "CHECK(payment_status IN ('unpaid_pending_cod','paid_cash','on_account','refunded','voided'))", $definition);
                DB::statement($definition);
                DB::statement(<<<'SQL'
                    INSERT INTO Orders_with_credit (order_id, order_number, customer_id, order_type, order_status, payment_status,
                        subtotal, discount, discount_reason, delivery_fee, total_amount, created_at, notes)
                    SELECT order_id, order_number, customer_id, order_type,
                        order_status, payment_status,
                        subtotal, discount, discount_reason, delivery_fee, total_amount, created_at, notes FROM Orders
                    SQL);
                DB::statement('DROP TABLE Orders');
                DB::statement('ALTER TABLE Orders_with_credit RENAME TO Orders');
                DB::statement('CREATE INDEX idx_orders_customer ON Orders(customer_id)');
                DB::statement("UPDATE Orders SET payment_status = 'on_account'
                    WHERE payment_status = 'unpaid_pending_cod'
                      AND EXISTS (SELECT 1 FROM Customer_Account_Ledger
                          WHERE order_id = Orders.order_id AND entry_type = 'charge')");
                if (DB::select('PRAGMA foreign_key_check')) {
                    throw new RuntimeException('Order status migration would break historical references.');
                }
            });
        } finally {
            DB::statement('PRAGMA foreign_keys = ON');
        }
    }

    public function down(): void
    {
        throw new RuntimeException('Restore the pre-migration backup to return to the legacy order states.');
    }
};
