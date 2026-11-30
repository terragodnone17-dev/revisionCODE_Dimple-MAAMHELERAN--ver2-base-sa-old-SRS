/**
 * Water Refilling Station Management System (WRSMS)
 * Main Application Controller & UI Logic
 * Standard ISO/IEC/IEEE 29148 Compliant Implementation
 */

class WRSMSApp {
  constructor() {
    this.currentView = "dashboard";
    this.cart = [];
    this.cartDiscount = 0;
    this.cartDiscountReason = "";
    this.cartPaymentMode = "cash"; // 'cash' or 'cod'
    this.selectedCustomerId = 0;
    this.confirmCallback = null;
  }

  async init() {
    console.log("Initializing application...");
    this.initClock();
    this.initEventListeners();

    // Check existing authentication session
    const hasSession = await window.wrsmsAuth.restoreSession();
    if (hasSession) {
      this.showAppView();
    } else {
      this.showAuthView();
    }
  }

  // Real-time Clock (Asia/Manila UTC+8)
  initClock() {
    const updateTime = () => {
      const el = document.getElementById("current-time-str");
      if (el) {
        el.textContent = DateTimeUtil.formatDateTime(new Date());
      }
    };
    updateTime();
    setInterval(updateTime, 1000);
  }

  showAuthView() {
    document.getElementById("auth-view").style.display = "flex";
    document.getElementById("app-view").style.display = "none";
    const lockout = window.wrsmsAuth.getLockoutStatus();
    if (lockout.isLocked) {
      const mins = Math.ceil(lockout.remainingMs / 60000);
      this.showAuthError(
        `Account locked for ${mins} minute(s) due to multiple failed login attempts.`,
      );
    } else {
      this.hideAuthError();
    }
  }

  async showAppView() {
    document.getElementById("auth-view").style.display = "none";
    document.getElementById("app-view").style.display = "flex";
    const user = window.wrsmsAuth.currentUser;
    if (user) {
      document.getElementById("sidebar-admin-name").textContent =
        user.full_name || user.username;
    }
    await this.refreshAll();
    this.checkDailyBackupReminder();
  }

  showAuthError(msg) {
    const el = document.getElementById("auth-error");
    el.textContent = msg;
    el.style.display = "block";
  }

  hideAuthError() {
    const el = document.getElementById("auth-error");
    el.style.display = "none";
  }

  // Toast Notification System
  showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    const toast = document.createElement("div");
    toast.className = "toast";
    let icon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    if (type === "success") {
      toast.style.background = "#065f46";
      icon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
    } else if (type === "danger" || type === "error") {
      toast.style.background = "#991b1b";
      icon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    } else if (type === "warning") {
      toast.style.background = "#92400e";
    }

    toast.innerHTML = `${icon}<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.3s ease";
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // View Navigation Switcher
  switchView(viewName) {
    this.currentView = viewName;
    document.querySelectorAll(".nav-item").forEach((el) => {
      if (el.getAttribute("data-view") === viewName) {
        el.classList.add("active");
      } else {
        el.classList.remove("active");
      }
    });

    document.querySelectorAll(".app-view-module").forEach((el) => {
      el.style.display = "none";
    });

    const target = document.getElementById(`view-${viewName}`);
    if (target) {
      target.style.display = "block";
    }

    // Update Topbar Title
    const titles = {
      dashboard: "Dashboard",
      pos: "Point of Sale (POS)",
      orders: "Orders History",
      products: "Products & Pricing",
      customers: "Customers & Ledgers",
      inventory: "Inventory & Reusable Containers",
      delivery: "Delivery Trips & COD Remittance",
      cash: "Cash Drawer & Daily Closing (Z-Reading)",
      reports: "Operational & Financial Reports",
      audit: "System Audit Logs",
      backup: "Backup & Restore",
      settings: "Settings",
    };
    document.getElementById("top-bar-title").textContent =
      titles[viewName] || "WRSMS";

    // Refresh specific view
    this.refreshView(viewName);
  }

  async refreshAll() {
    await this.renderDashboard();
    await this.renderPOSCatalog();
    await this.renderOrdersTable();
    await this.renderProductsTable();
    await this.renderCustomersTable();
    await this.renderInventoryView();
    await this.renderDeliveryView();
    await this.renderCashView();
    await this.renderAuditLogsTable();
    await this.renderBackupHistoryTable();
  }

  async refreshView(viewName) {
    switch (viewName) {
      case "dashboard":
        await this.renderDashboard();
        break;
      case "pos":
        await this.renderPOSCatalog();
        break;
      case "orders":
        await this.renderOrdersTable();
        break;
      case "products":
        await this.renderProductsTable();
        break;
      case "customers":
        await this.renderCustomersTable();
        break;
      case "inventory":
        await this.renderInventoryView();
        break;
      case "delivery":
        await this.renderDeliveryView();
        break;
      case "cash":
        await this.renderCashView();
        break;
      case "reports":
        await this.initReportsView();
        break;
      case "audit":
        await this.renderAuditLogsTable();
        break;
      case "backup":
        await this.renderBackupHistoryTable();
        break;
    }
  }

  // =========================================================================
  // 1. DASHBOARD CONTROLLER (FR-DASH)
  // =========================================================================
  async depositTotalsByOrder() {
    const totals = new Map();
    for (const item of await window.wrsmsDB.getAll("Order_Items")) {
      if (item.deposit_amount > 0) totals.set(item.order_id, (totals.get(item.order_id) ?? 0) + item.deposit_amount);
    }
    return totals;
  }

  async renderDashboard(range = "today") {
    const orders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const cStats = await window.wrsmsDB.getContainerStats();

    // Date filtering
    const now = new Date();
    const todayStr = DateTimeUtil.todayDateStr();

    let filteredOrders = orders;
    if (range === "today") {
      filteredOrders = orders.filter(
        (o) => o.created_at && DateTimeUtil.toDateOnlyStr(o.created_at) === todayStr,
      );
      document.getElementById("stat-sales-period").textContent = "For Today";
    } else if (range === "week") {
      const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      filteredOrders = orders.filter(
        (o) => new Date(o.created_at) >= oneWeekAgo,
      );
      document.getElementById("stat-sales-period").textContent = "Last 7 Days";
    } else if (range === "month") {
      const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      filteredOrders = orders.filter(
        (o) => new Date(o.created_at) >= oneMonthAgo,
      );
      document.getElementById("stat-sales-period").textContent = "Last 30 Days";
    }

    const ledger = await window.wrsmsDB.getAll("Customer_Account_Ledger");
    document.getElementById("stat-receivables").textContent = Currency.formatPHP(this.accountBalance(ledger));

    const depositsByOrder = await this.depositTotalsByOrder();
    // Total Completed Sales
    let totalSalesCentavos = 0;
    let completedCount = 0;
    let pendingCount = 0;
    let preparingCount = 0;
    let dispatchedCount = 0;
    let cancelledCount = 0;

    for (const o of filteredOrders) {
      if (o.order_status === "completed") {
        totalSalesCentavos += o.total_amount - (depositsByOrder.get(o.order_id) ?? 0);
        completedCount++;
      } else if (o.order_status === "pending") pendingCount++;
      else if (o.order_status === "preparing") preparingCount++;
      else if (o.order_status === "dispatched") dispatchedCount++;
      else if (["cancelled", "voided"].includes(o.order_status)) cancelledCount++;
    }

    document.getElementById("stat-total-sales").textContent =
      Currency.formatPHP(totalSalesCentavos);
    document.getElementById("stat-order-count").textContent = completedCount;

    document.getElementById("dash-count-pending").textContent = pendingCount;
    document.getElementById("dash-count-preparing").textContent =
      preparingCount;
    document.getElementById("dash-count-dispatched").textContent =
      dispatchedCount;
    document.getElementById("dash-count-completed").textContent =
      completedCount;
    document.getElementById("dash-count-cancelled").textContent =
      cancelledCount;

    // COD Awaiting Remittance (from dispatched delivery trips)
    const trips = await window.wrsmsDB.getAll("Delivery_Trips");
    const allTripOrders = await window.wrsmsDB.getAll("Delivery_Trip_Orders");
    let codDue = 0;
    for (const t of trips) {
      if (t.trip_status === "dispatched") {
        const myOrders = allTripOrders
          .filter((to) => to.trip_id === t.trip_id)
          .map((to) => orders.find((o) => o.order_id === to.order_id))
          .filter(Boolean);
        for (const o of myOrders) {
          if (o.payment_status === "unpaid_pending_cod") {
            codDue += Number(o.total_amount) || 0;
          }
        }
      }
    }
    document.getElementById("stat-cod-due").textContent =
      Currency.formatPHP(codDue);

    // Reusable Container Stats
    document.getElementById("dash-container-filled").textContent =
      cStats.filledAvailable;
    document.getElementById("dash-container-empty").textContent =
      cStats.emptyAtStation;
    document.getElementById("dash-container-held").textContent =
      cStats.customerHeld;
    document.getElementById("dash-container-damaged").textContent =
      cStats.damagedLost;

    // Low Stock Alert Check (FR-DASH-03, FR-INV-06)
    const products = await window.wrsmsDB.getAll("Products");
    const lowStockItems = [];
    for (const p of products) {
      if (p.is_active && p.tracks_stock) {
        const stock = await window.wrsmsDB.getProductStock(p.product_id);
        if (stock <= (p.minimum_stock || 0)) {
          lowStockItems.push(
            `${p.name} (Stock: ${stock}, Min: ${p.minimum_stock})`,
          );
        }
      }
    }

    const lowStockAlert = document.getElementById("dashboard-low-stock-alert");
    const lowStockBadge = document.getElementById("low-stock-badge");
    if (lowStockItems.length > 0) {
      lowStockAlert.style.display = "block";
      document.getElementById("dashboard-low-stock-msg").textContent =
        `${lowStockItems.length} product(s) at or below threshold: ${lowStockItems.join("; ")}`;
      lowStockBadge.textContent = lowStockItems.length;
      lowStockBadge.style.display = "inline-block";
    } else {
      lowStockAlert.style.display = "none";
      lowStockBadge.style.display = "none";
    }

    // Recent Orders List (FR-DASH-05)
    const recentOrders = [...orders].reverse().slice(0, 6);
    const tbody = document.getElementById("dash-recent-orders-body");
    if (recentOrders.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No orders recorded yet.</td></tr>';
    } else {
      tbody.innerHTML = recentOrders
        .map((o) => {
          let custName = "Walk-In Guest";
          if (o.customer_id) {
            const c = customers.find((x) => x.customer_id === o.customer_id);
            if (c) custName = c.full_name;
          }
          const badgeClass =
            o.order_status === "completed"
              ? "badge-success"
              : ["cancelled", "voided"].includes(o.order_status)
                ? "badge-danger"
                : o.order_status === "preparing"
                  ? "badge-warning"
                  : "badge-info";

          return `
          <tr>
            <td><strong>${o.order_number}</strong></td>
            <td>${DateTimeUtil.formatDateTime(o.created_at)}</td>
            <td>${custName}</td>
            <td><span class="badge badge-neutral">${o.order_type || "Walk-In"}</span></td>
            <td><strong>${Currency.formatPHP(o.total_amount)}</strong></td>
            <td><span class="badge ${badgeClass}">${o.order_status}</span></td>
          </tr>
        `;
        })
        .join("");
    }
  }

  // =========================================================================
  // 2. POINT OF SALE (POS) CONTROLLER (FR-ORD, FR-INV, FR-CASH)
  // =========================================================================
  async updatePOSCustomerInfo() {
    const custInfoEl = document.getElementById("pos-cust-info");
    const custSelect = document.getElementById("pos-customer-select");
    if (!custInfoEl || !custSelect) return;

    const customerId = Number(custSelect.value);
    if (!customerId) {
      custInfoEl.style.display = "none";
      custInfoEl.innerHTML = "";
      return;
    }

    try {
      const customer = await window.wrsmsDB.getById("Customers", customerId);
      if (!customer) {
        custInfoEl.style.display = "none";
        custInfoEl.innerHTML = "";
        return;
      }

      const heldContainers =
        await window.wrsmsDB.getCustomerContainerBalance(customerId);

      custInfoEl.style.display = "block";
      custInfoEl.innerHTML = `
        <span style="margin-left: 8px;">Custody: <strong>${heldContainers} bottle(s)</strong></span>
      `;
    } catch (err) {
      console.warn("Error updating POS customer info:", err);
    }
  }

  async populatePOSCustomerDropdown(selectedId = null) {
    const custSelect = document.getElementById("pos-customer-select");
    if (!custSelect) return;
    try {
      const currentVal = selectedId ? String(selectedId) : custSelect.value;
      const customers = await window.wrsmsDB.getAll("Customers");
      const activeCustomers = customers.filter((c) =>
        Boolean(
          Number(c.is_active) || c.is_active === true || c.is_active === "1",
        ),
      );
      custSelect.innerHTML =
        `<option value="0">Walk-In Guest (No Profile)</option>` +
        activeCustomers
          .map(
            (c) => `
          <option value="${c.customer_id}">${c.full_name} (${c.customer_type})</option>
        `,
          )
          .join("");
      if (
        currentVal &&
        Array.from(custSelect.options).some((o) => o.value === currentVal)
      ) {
        custSelect.value = currentVal;
      }
      await this.updatePOSCustomerInfo();
    } catch (err) {
      console.warn("Error populating POS customer dropdown:", err);
    }
  }

  async renderPOSCatalog() {
    try {
      await this.populatePOSCustomerDropdown();
    } catch (e) {
      console.warn("Failed to populate POS customer dropdown:", e);
    }

    const products = await window.wrsmsDB.getAll("Products");

    // Catalog Tiles
    const activeCategory =
      document.querySelector(".pos-cat-btn.active")?.dataset.cat || "all";
    const searchQuery = (
      document.getElementById("pos-search-input")?.value || ""
    ).toLowerCase();

    let filtered = products.filter((p) =>
      Boolean(
        Number(p.is_active) || p.is_active === true || p.is_active === "1",
      ),
    );
    if (activeCategory !== "all") {
      filtered = filtered.filter((p) => p.category === activeCategory);
    }
    if (searchQuery) {
      filtered = filtered.filter(
        (p) => p.name && p.name.toLowerCase().includes(searchQuery),
      );
    }

    const grid = document.getElementById("pos-product-grid");
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML =
        '<div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 40px;">No matching active products found.</div>';
      return;
    }

    let html = "";
    for (const prod of filtered) {
      let stockDisplay = "";
      if (prod.tracks_stock) {
        const stock = await window.wrsmsDB.getProductStock(prod.product_id);
        const isLow = stock <= (prod.minimum_stock || 0);
        stockDisplay = `<div class="pos-product-meta" style="${isLow ? "color: #dc2626; font-weight: 600;" : ""}">Available: ${stock} ${prod.unit}</div>`;
      }
      html += `
        <div class="pos-product-card" onclick="window.wrsmsApp.addToCart(${prod.product_id})">
          <div>
            <div class="pos-product-name">${prod.name}</div>
            <div class="pos-product-meta">${prod.category} &bull; ${prod.unit}</div>
            ${stockDisplay}
          </div>
          <div class="pos-product-price">${Currency.formatPHP(prod.unit_price)}</div>
        </div>
      `;
    }
    grid.innerHTML = html;
  }

  async addToCart(productId) {
    const prod = await window.wrsmsDB.getById("Products", productId);
    if (!prod || !prod.is_active) {
      this.showToast("Product is currently inactive.", "warning");
      return;
    }

    const existing = this.cart.find((item) => item.product_id === productId);
    if (existing) {
      existing.quantity += 1;
    } else {
      // Default container swap option: for refills -> 1-to-1 swap; others -> no_container
      const defaultSwap =
        prod.category === "Refill" ? "swap_1to1" : "no_container";
      this.cart.push({
        product_id: prod.product_id,
        name: prod.name,
        category: prod.category,
        unit: prod.unit,
        unit_price: prod.unit_price,
        quantity: 1,
        swap_type: defaultSwap,
        deposit_per_unit:
          prod.category === "Refill" ? prod.container_deposit : 0,
      });
    }
    this.renderCart();
  }

  updateCartQty(productId, delta) {
    const item = this.cart.find((i) => i.product_id === productId);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) {
      this.cart = this.cart.filter((i) => i.product_id !== productId);
    }
    this.renderCart();
  }

  updateCartSwapType(productId, swapType) {
    const item = this.cart.find((i) => i.product_id === productId);
    if (!item) return;
    item.swap_type = swapType;
    this.renderCart();
  }

  renderCart() {
    const container = document.getElementById("pos-cart-items");
    if (this.cart.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; color: var(--text-muted); font-size: 13px;">
          <p>Cart is empty</p>
          <p style="font-size: 11.5px; margin-top: 4px;">Select items from the catalog on the left</p>
        </div>
      `;
      this.updateCartTotals(0, 0);
      return;
    }

    let subtotalCentavos = 0;
    let depositsCentavos = 0;

    let html = "";
    for (const item of this.cart) {
      const lineItemTotal = item.unit_price * item.quantity;
      subtotalCentavos += lineItemTotal;

      let lineDeposit = 0;
      if (item.swap_type === "borrow_deposit") {
        lineDeposit = item.deposit_per_unit * item.quantity;
        depositsCentavos += lineDeposit;
      }

      html += `
        <div class="pos-cart-item">
          <div class="pos-item-header">
            <span>${item.name}</span>
            <span>${Currency.formatPHP(lineItemTotal)}</span>
          </div>
          <div class="pos-item-options">
            <div class="qty-control">
              <button class="qty-btn" onclick="window.wrsmsApp.updateCartQty(${item.product_id}, -1)">&minus;</button>
              <span class="qty-val">${item.quantity}</span>
              <button class="qty-btn" onclick="window.wrsmsApp.updateCartQty(${item.product_id}, 1)">&plus;</button>
            </div>
            ${
              item.category === "Refill"
                ? `
              <select class="form-select" style="font-size: 11.5px; padding: 3px 6px; width: auto;" onchange="window.wrsmsApp.updateCartSwapType(${item.product_id}, this.value)">
                <option value="swap_1to1" ${item.swap_type === "swap_1to1" ? "selected" : ""}>1-to-1 Swap (₱0)</option>
                <option value="purchase_new" ${item.swap_type === "purchase_new" ? "selected" : ""}>Bought New Bottle</option>
                ${item.deposit_per_unit > 0 ? `<option value="borrow_deposit" ${item.swap_type === "borrow_deposit" ? "selected" : ""}>Borrow with Cash Deposit</option>` : ""}
              </select>
            `
                : `<span style="font-size: 11px; color: var(--text-muted);">${item.unit}</span>`
            }
          </div>
          ${
            lineDeposit > 0
              ? `
            <div style="font-size: 11px; color: #0284c7; margin-top: 4px;">
              + Refundable Deposit: ${Currency.formatPHP(lineDeposit)} (${item.quantity} containers)
            </div>
          `
              : ""
          }
        </div>
      `;
    }

    container.innerHTML = html;
    this.updateCartTotals(subtotalCentavos, depositsCentavos);
  }

  getDeliveryFee(orderType) {
    if (orderType !== "Delivery") return 0;
    const input = document.getElementById("pos-delivery-fee");
    if (input.value === "" || !input.validity.valid) return null;
    const fee = Currency.toCentavos(input.value);
    return Number.isSafeInteger(fee) && fee >= 0 ? fee : null;
  }

  updateCartTotals(subtotalCentavos, depositsCentavos) {
    const orderType = document.getElementById("pos-order-type").value;
    const isDelivery = orderType === "Delivery";
    document.getElementById("pos-delivery-fee-row").hidden = !isDelivery;
    document.getElementById("pos-delivery-fee").disabled = !isDelivery;
    const deliveryFee = this.getDeliveryFee(orderType);
    const totalDueCentavos = Math.max(
      0,
      subtotalCentavos + depositsCentavos + (deliveryFee ?? 0) - this.cartDiscount,
    );

    document.getElementById("pos-subtotal").textContent =
      Currency.formatPHP(subtotalCentavos);
    document.getElementById("pos-deposits").textContent =
      Currency.formatPHP(depositsCentavos);

    const discountRow = document.getElementById("pos-discount-row");
    if (this.cartDiscount > 0) {
      discountRow.style.display = "flex";
      document.getElementById("pos-discount-label").textContent =
        `Discount (${this.cartDiscountReason || "Authorized"})`;
      document.getElementById("pos-discount-val").textContent =
        `-${Currency.formatPHP(this.cartDiscount)}`;
    } else {
      discountRow.style.display = "none";
    }

    document.getElementById("pos-total-amount").textContent =
      Currency.formatPHP(totalDueCentavos);

    this.calcChange();
  }

  calcChange() {
    const totalDueStr = document
      .getElementById("pos-total-amount")
      .textContent.replace("₱", "")
      .replace(/,/g, "");
    const totalDueCentavos = Currency.toCentavos(Number(totalDueStr) || 0);

    const tenderedInput = document.getElementById("pos-cash-tendered");
    const changeOutput = document.getElementById("pos-change-due");

    const tenderedPesos = Number(tenderedInput.value) || 0;
    const tenderedCentavos = Currency.toCentavos(tenderedPesos);

    if (document.getElementById("pos-on-account").checked) {
      changeOutput.value = "On account";
      return;
    }
    if (this.cartPaymentMode === "cod") {
      changeOutput.value = "Pay on delivery";
      changeOutput.style.color = "#b45309";
      return;
    }

    if (tenderedCentavos >= totalDueCentavos) {
      const changeCentavos = tenderedCentavos - totalDueCentavos;
      changeOutput.value = Currency.formatPHP(changeCentavos);
      changeOutput.style.color = "var(--success)";
    } else {
      changeOutput.value = "Insufficient Cash";
      changeOutput.style.color = "var(--danger)";
    }
  }

  // POS Order Submission (Atomically updates Orders, Items, Payments/Ledger, Containers, Inventory)
  async submitPOSOrder() {
    if (this.cart.length === 0) {
      this.showToast("Please add items to the cart first.", "warning");
      return;
    }

    const cart = this.cart.map(item => ({ ...item }));
    const paymentMode = document.getElementById("pos-on-account").checked ? "credit" : this.cartPaymentMode;
    const discount = this.cartDiscount;
    const discountReason = this.cartDiscountReason;
    const tenderedCentavos = Currency.toCentavos(Number(document.getElementById("pos-cash-tendered").value));

    const orderType = document.getElementById("pos-order-type").value;
    const deliveryFee = this.getDeliveryFee(orderType);
    if (deliveryFee === null) {
      const input = document.getElementById("pos-delivery-fee");
      input.focus();
      this.showToast("Enter a delivery fee of ₱0.00 or more, with up to two decimal places.", "warning");
      return;
    }
    const customerId =
      Number(document.getElementById("pos-customer-select").value) || null;

    // Delivery orders require a registered customer profile
    if (orderType === "Delivery" && !customerId) {
      this.showToast(
        "Delivery orders require a registered customer profile (cannot use Walk-In Guest). Please select or add a customer.",
        "danger",
      );
      return;
    }

    if (orderType === "Walk-In" && paymentMode === "cod") {
      this.showToast(
        "Walk-In Counter orders cannot use COD (Cash on Delivery). Physical cash is required.",
        "danger",
      );
      return;
    }

    let subtotalCentavos = 0;
    let depositsCentavos = 0;
    for (const item of cart) {
      subtotalCentavos += item.unit_price * item.quantity;
      if (item.swap_type === "borrow_deposit") {
        depositsCentavos += item.deposit_per_unit * item.quantity;
      }
    }
    const totalAmountCentavos = Math.max(
      0,
      subtotalCentavos + depositsCentavos + deliveryFee - discount,
    );

    if (!Number.isSafeInteger(totalAmountCentavos)) throw new Error("The order total is too large.");

    if (depositsCentavos && (!customerId || paymentMode !== "cash")) {
      throw new Error("Select a named customer and pay at the counter to record a refundable deposit.");
    }
    let overrideReason = "";
    if (paymentMode === "credit") {
      const customer = customerId && await window.wrsmsDB.getById("Customers", customerId);
      if (!customer?.is_active || customer.credit_limit <= 0 || totalAmountCentavos <= 0) {
        throw new Error("Select an approved customer with a positive credit limit and a positive charge.");
      }
      const ledger = await window.wrsmsDB.getAll("Customer_Account_Ledger");
      const balance = this.accountBalance(ledger.filter(entry => entry.customer_id === customerId));
      if (balance + totalAmountCentavos > customer.credit_limit) {
        overrideReason = window.prompt("Credit limit exceeded. Enter a reason to approve this order.")?.trim();
        if (!overrideReason) return;
      }
    } else if (paymentMode === "cod") {
      if (orderType !== "Delivery" || !customerId) throw new Error("COD requires delivery and an active customer.");
    } else {
      // Physical Cash Sale Validation (FR-ORD-04) - same for Walk-In Counter and Delivery
      if (tenderedCentavos < totalAmountCentavos) {
        this.showToast(
          "Cash tendered is less than the total amount due.",
          "danger",
        );
        return;
      }
    }

    const orderRecord = await window.wrsmsDB.transaction(async db => {
      // Generate Order Number
      const orderNumber = await db.generateOrderNumber();
      const orderStatus = orderType === "Delivery" ? "pending" : "completed";
      if (customerId && !(await db.getById("Customers", customerId))?.is_active) {
        throw new Error("Select an active customer.");
      }
      const paymentStatus = { cod: "unpaid_pending_cod", credit: "on_account", cash: "paid_cash" }[paymentMode];
      if (overrideReason) await db.logAudit("CREDIT_LIMIT_OVERRIDE", "Orders", orderNumber, overrideReason, "", { totalAmountCentavos });

      if (discount > 0) {
        if (!discountReason.trim()) throw new Error("A discount reason is required.");
        await db.logAudit("PRICE_OVERRIDE", "Orders", orderNumber, discountReason, "", { discount });
      }

      // 1. Insert Order
      const orderRecord = await db.insert("Orders", {
        order_number: orderNumber,
        customer_id: customerId,
        order_type: orderType,
        order_status: orderStatus,
        payment_status: paymentStatus,
        subtotal: subtotalCentavos,
        discount: discount,
        discount_reason: discountReason,
        delivery_fee: deliveryFee,
        total_amount: totalAmountCentavos,
        created_at: DateTimeUtil.nowISO(),
        notes: `${orderType} order processed at station counter`,
      });

      // 2. Insert Order Items & Update Inventory Movements
      for (const item of cart) {
        await db.insert("Order_Items", {
          order_id: orderRecord.order_id,
          product_id: item.product_id,
          quantity: item.quantity,
          unit_price_at_sale: item.unit_price,
          line_total: item.unit_price * item.quantity,
          swap_type: item.swap_type,
          deposit_amount:
            item.swap_type === "borrow_deposit"
              ? item.deposit_per_unit * item.quantity
              : 0,
        });

        // Deduct stock for tracked product (FR-INV-01)
        const prod = await db.getById("Products", item.product_id);
        if (!prod?.is_active) throw new Error("An item in the cart is no longer active.");
        if (prod.tracks_stock && await db.getProductStock(prod.product_id) < item.quantity) {
          throw new Error("Insufficient stock for " + prod.name + ".");
        }
        if (prod && prod.tracks_stock) {
          await db.insert("Inventory_Movements", {
            product_id: prod.product_id,
            movement_type: "sale_deduction",
            quantity: item.quantity,
            related_order_id: orderRecord.order_id,
            reason: `Sale deduction for ${orderNumber}`,
            created_at: DateTimeUtil.nowISO(),
            admin_id: 1,
          });
        }

        // Reusable Container movements (FR-INV-03, FR-INV-04)
        if (item.category === "Refill" || item.category === "Container") {
          const isSwap = item.swap_type === "swap_1to1";
          const isBorrowed = item.swap_type === "borrow_deposit";
          await db.insert("Container_Ledger", {
            customer_id: customerId,
            order_id: orderRecord.order_id,
            movement_type: isSwap ? "swap_1to1" : isBorrowed ? "borrow_issued" : "order_issue",
            qty_issued: item.quantity,
            qty_returned: isSwap ? item.quantity : 0,
            deposit_amount: isBorrowed ? item.deposit_per_unit * item.quantity : 0,
            entry_date: DateTimeUtil.nowISO(),
            notes: item.name + " for " + orderNumber,
          });
        }
      }

      // 3. Record Payment or Customer Account Ledger Charge
      if (paymentMode === "cash") {
        // Physical Cash Sale: cash collected at counter (for both Walk-In and Delivery)
        const changeCentavos = tenderedCentavos - totalAmountCentavos;

        await db.insert("Payments", {
          order_id: orderRecord.order_id,
          customer_id: customerId,
          transaction_type: "cash_sale",
          amount: totalAmountCentavos,
          cash_tendered: tenderedCentavos,
          change_due: changeCentavos,
          received_at: DateTimeUtil.nowISO(),
          reference_note: `Physical cash collected at counter for ${orderNumber} (${orderType})`,
        });
      }
      if (paymentMode === "credit") {
        await db.insert("Customer_Account_Ledger", {
          customer_id: customerId, order_id: orderRecord.order_id, entry_type: "charge",
          debit_amount: totalAmountCentavos, credit_amount: 0, entry_date: DateTimeUtil.nowISO(),
          notes: "Approved on-account sale",
        });
      }
      return orderRecord;
    });
    const orderNumber = orderRecord.order_number;

    this.showToast(`Order ${orderNumber} saved successfully!`, "success");

    // Display Printable Receipt (FR-ORD-07)
    await this.showReceiptModal(orderRecord.order_id);

    // Reset POS State
    this.cart = [];
    this.cartDiscount = 0;
    this.cartDiscountReason = "";
    document.getElementById("pos-on-account").checked = false;
    document.getElementById("pos-on-account").dispatchEvent(new Event("change"));
    document.getElementById("pos-delivery-fee").value = "";
    document.getElementById("pos-cash-tendered").value = "";
    document.getElementById("pos-change-due").value = "₱0.00";
    this.renderCart();
    await this.renderDashboard();
    await this.renderCustomersTable();
    await this.renderInventoryView();
    await this.renderOrdersTable();
  }

  // =========================================================================
  // 3. RECEIPT PREVIEW (FR-ORD-07)
  // =========================================================================
  async showReceiptModal(orderId) {
    const order = await window.wrsmsDB.getById("Orders", orderId);
    if (!order) return;

    const items = await window.wrsmsDB.getAll("Order_Items");
    const orderItems = items.filter((i) => i.order_id === order.order_id);
    const payments = await window.wrsmsDB.getAll("Payments");
    const payment = payments.find((p) => p.order_id === order.order_id);

    let customerName = "Walk-In Guest";
    let customerAddress = "";
    let customerPhone = "";
    if (order.customer_id) {
      const c = await window.wrsmsDB.getById("Customers", order.customer_id);
      if (c) {
        customerName = c.full_name;
        customerAddress = c.address || "";
        customerPhone = c.phone || "";
      }
    }

    let itemsHtml = orderItems
      .map(
        (item) => `
      <div class="receipt-row" style="margin-bottom: 4px;">
        <span>${item.quantity}x ${item.line_total ? Currency.formatPHP(item.unit_price_at_sale) : ""}</span>
        <span>${Currency.formatPHP(item.line_total)}</span>
      </div>
      <div style="font-size: 11px; color: #475569; margin-bottom: 6px;">
        &nbsp;&nbsp;(${item.swap_type === "borrow_deposit" ? "Borrowed w/ Deposit" : item.swap_type === "swap_1to1" ? "1-to-1 Swap" : "Direct Purchase"})
      </div>
    `,
      )
      .join("");

    const container = document.getElementById("receipt-print-container");
    container.innerHTML = `
      <div class="receipt-paper">
        <div class="receipt-center">
          <h2 style="font-size: 16px; font-weight: bold; margin-bottom: 2px;">AQUA PURE WATER REFILLING</h2>
          <p style="font-size: 11px;">Station Management System &bull; Cash Counter</p>
          <p style="font-size: 11px;">Poblacion, Station Main Terminal</p>
          <p style="font-size: 11px;">Tel: 0917-000-1122</p>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-row">
          <span>Order No:</span>
          <strong>${order.order_number}</strong>
        </div>
        <div class="receipt-row">
          <span>Date/Time:</span>
          <span>${DateTimeUtil.formatDateTime(order.created_at)}</span>
        </div>
        <div class="receipt-row">
          <span>Customer:</span>
          <span>${customerName}</span>
        </div>
        ${
          order.order_type === "Delivery" && customerAddress
            ? `
        <div class="receipt-row" style="align-items: flex-start;">
          <span>Address:</span>
          <span style="text-align: right; max-width: 170px; word-break: break-word;">${customerAddress}</span>
        </div>
        `
            : ""
        }
        ${
          order.order_type === "Delivery" && customerPhone
            ? `
        <div class="receipt-row">
          <span>Phone:</span>
          <span>${customerPhone}</span>
        </div>
        `
            : ""
        }
        <div class="receipt-row">
          <span>Order Mode:</span>
          <span>${order.order_type}</span>
        </div>
        <div class="receipt-divider"></div>
        <div style="font-weight: bold; margin-bottom: 6px;">ITEMS ORDERED:</div>
        ${itemsHtml}
        <div class="receipt-divider"></div>
        <div class="receipt-row">
          <span>Subtotal:</span>
          <span>${Currency.formatPHP(order.subtotal)}</span>
        </div>
        ${order.delivery_fee > 0 ? `<div class="receipt-row">
          <span>Delivery fee:</span>
          <span>${Currency.formatPHP(order.delivery_fee)}</span>
        </div>` : ""}
        ${
          order.discount > 0
            ? `
          <div class="receipt-row" style="color: #dc2626;">
            <span>Discount:</span>
            <span>-${Currency.formatPHP(order.discount)}</span>
          </div>
        `
            : ""
        }
        <div class="receipt-row" style="font-size: 15px; font-weight: bold; margin-top: 4px;">
          <span>TOTAL DUE:</span>
          <span>${Currency.formatPHP(order.total_amount)}</span>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-row">
          <span>Payment Mode:</span>
          <strong>${({ paid_cash: "Physical Cash", on_account: "On Account", unpaid_pending_cod: "COD - Cash on Delivery", voided: "Voided", refunded: "Refunded" })[order.payment_status]}</strong>
        </div>
        ${
          payment
            ? `
          <div class="receipt-row">
            <span>Cash Tendered:</span>
            <span>${Currency.formatPHP(payment.cash_tendered)}</span>
          </div>
          <div class="receipt-row">
            <span>Change Due:</span>
            <strong>${Currency.formatPHP(payment.change_due)}</strong>
          </div>
        `
            : ""
        }
        <div class="receipt-divider"></div>
        <div class="receipt-center" style="font-size: 11px; margin-top: 10px;">
          <p>Thank you for choosing Aqua Pure!</p>
          <p>Fresh &bull; Clean &bull; Mineral &amp; Purified Water</p>
          <p style="margin-top: 4px; font-family: monospace;">ISO/IEC/IEEE 29148 Standard POS Output</p>
        </div>
      </div>
    `;

    this.openModal("modal-receipt");
  }

  // =========================================================================
  // 4. ORDERS HISTORY VIEW (FR-ORD-06, FR-ORD-08)
  // =========================================================================
  async renderOrdersTable() {
    const orders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const payments = await window.wrsmsDB.getAll("Payments");

    const search = (
      document.getElementById("orders-search")?.value || ""
    ).toLowerCase();
    const filterStatus =
      document.getElementById("orders-status-filter")?.value || "all";

    let list = [...orders].reverse();
    if (filterStatus !== "all") {
      list = list.filter((o) => o.order_status === filterStatus);
    }
    if (search) {
      list = list.filter((o) => o.order_number.toLowerCase().includes(search));
    }

    const tbody = document.getElementById("orders-table-body");
    if (list.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">No matching order records found.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((o) => {
        let custName = "Walk-In Guest";
        if (o.customer_id) {
          const c = customers.find((x) => x.customer_id === o.customer_id);
          if (c) custName = c.full_name;
        }
        const badgeClass =
          o.order_status === "completed"
            ? "badge-success"
            : ["cancelled", "voided"].includes(o.order_status)
              ? "badge-danger"
              : o.order_status === "preparing"
                ? "badge-warning"
                : "badge-info";

        const canCancel =
          !["cancelled", "voided"].includes(o.order_status);

        const codReceived = payments.filter(payment => payment.order_id === o.order_id &&
          payment.transaction_type === "delivery_cod").reduce((sum, payment) => sum + payment.amount, 0);
        const paymentLabel = o.payment_status === "unpaid_pending_cod"
          ? `Pending COD · ${Currency.formatPHP(Math.max(0, o.total_amount - codReceived))} due`
          : o.payment_status;

        return `
        <tr>
          <td><strong>${o.order_number}</strong></td>
          <td>${DateTimeUtil.formatDateTime(o.created_at)}</td>
          <td><span class="badge badge-neutral">${o.order_type}</span></td>
          <td>${custName}</td>
          <td><span class="badge ${o.payment_status === "paid_cash" ? "badge-success" : o.payment_status === "cancelled" ? "badge-danger" : o.payment_status === "unpaid_pending_cod" ? "badge-neutral" : "badge-warning"}">${paymentLabel}</span></td>
          <td><strong>${Currency.formatPHP(o.total_amount)}</strong></td>
          <td><span class="badge ${badgeClass}">${o.order_status}</span></td>
          <td>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.showReceiptModal(${o.order_id})">Receipt</button>
              ${["pending", "preparing"].includes(o.order_status) ? `<button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.editOrderNotes(${o.order_id})">Edit Notes</button>` : ""}
              ${
                canCancel
                  ? `
                <button class="btn btn-warning btn-sm" onclick="window.wrsmsApp.promptCancelOrder(${o.order_id}, ${o.order_status === "completed"})">${o.order_status === "completed" ? "Void / Reverse" : "Cancel"}</button>
              `
                  : ""
              }
              ${
                o.order_status === "pending" || (o.order_status === "preparing" && o.order_type !== "Delivery")
                  ? `
                <button class="btn btn-success btn-sm" onclick="window.wrsmsApp.markOrderCompleted(${o.order_id})">Complete</button>
              `
                  : ""
              }

            </div>
          </td>
        </tr>
      `;
      })
      .join("");
  }

  // Cancel Order with Mandatory Reason & Reversal (FR-ORD-08)
  async editOrderNotes(orderId) {
    const db = window.wrsmsDB;
    const order = await db.getById("Orders", orderId);
    if (!order || !["pending", "preparing"].includes(order.order_status)) return;
    const notes = window.prompt("Edit order notes", order.notes || "");
    if (notes === null) return;
    try {
      await db.update("Orders", orderId, { notes: notes.trim() });
      await this.renderOrdersTable();
      this.showToast("Order notes saved.", "success");
    } catch (error) {
      this.showToast(error.message, "danger");
    }
  }

  promptCancelOrder(orderId, reversing) {
    this.openConfirmation(
      reversing ? "Void / Reverse Completed Order" : "Cancel Order",
      "Reverse the recorded stock and container movements? The original order remains in history. Record any physical cash refund in Cash Management.",
      true,
      async (reason) => {
        const order = await window.wrsmsDB.transaction(async db => {
          const original = await db.getById("Orders", orderId);
          if (!original || ["cancelled", "voided"].includes(original.order_status)) {
            throw new Error("This order is missing or has already been cancelled.");
          }
          const now = DateTimeUtil.nowISO();
          if ((original.order_status === "completed") !== reversing) throw new Error("Order status changed. Refresh Order History.");
          await db.update("Orders", orderId, {
            order_status: reversing ? "voided" : "cancelled",
            payment_status: "voided",
            notes: [original.notes, (reversing ? "Voided: " : "Cancelled: ") + reason].filter(Boolean).join(" | "),
          });

          const entries = (await db.getAll("Customer_Account_Ledger")).filter(entry => entry.order_id === orderId);
          const outstanding = this.accountBalance(entries);
          if (outstanding > 0) {
            await db.insert("Customer_Account_Ledger", {
              customer_id: original.customer_id, order_id: orderId, entry_type: "adjustment",
              debit_amount: 0, credit_amount: outstanding, entry_date: now, notes: reason,
            });
          }

          const stock = await db.getAll("Inventory_Movements");
          for (const movement of stock.filter(row => row.related_order_id === orderId && row.movement_type === "sale_deduction")) {
            await db.insert("Inventory_Movements", {
              product_id: movement.product_id,
              movement_type: "manual_add",
              quantity: movement.quantity,
              related_order_id: orderId,
              reason: "Reversal of movement #" + movement.movement_id + ": " + reason,
              created_at: now,
              admin_id: 1,
            });
          }

          const containers = await db.getAll("Container_Ledger");
          for (const entry of containers.filter(row => row.order_id === orderId)) {
            await db.insert("Container_Ledger", {
              customer_id: entry.customer_id,
              order_id: orderId,
              movement_type: "manual_adjustment",
              qty_issued: entry.qty_returned,
              qty_returned: entry.qty_issued,
              deposit_amount: 0,
              entry_date: now,
              notes: "Reversal of container entry #" + entry.container_entry_id + ": " + reason,
            });
          }

          const links = await db.getAll("Delivery_Trip_Orders");
          for (const link of links.filter(row => row.order_id === orderId && row.delivery_result === "dispatched")) {
            await db.update("Delivery_Trip_Orders", link.trip_order_id, {
              delivery_result: "returned",
              notes: "Order cancelled: " + reason,
            });
          }

          await db.logAudit(reversing ? "ORDER_VOID" : "ORDER_CANCEL", "Orders", original.order_number, reason,
            { status: original.order_status, payment_status: original.payment_status },
            { status: reversing ? "voided" : "cancelled", payment_status: "voided" });
          return original;
        });

        this.showToast(
          `Order ${order.order_number} ${reversing ? "voided" : "cancelled"} and reversed.`,
          "info",
        );
        await this.renderOrdersTable();
        await this.renderCustomersTable();
        await this.renderInventoryView();
        await this.renderDashboard();
        await this.renderCashView();
        await this.renderDeliveryView();
        if (this.currentView === "reports") {
          await this.generateReport();
        }
      },
    );
  }

  async markOrderCompleted(orderId) {
    const order = await window.wrsmsDB.getById("Orders", orderId);
    if (!order) return;

    if (order.order_type === "Delivery") {
      await window.wrsmsDB.update("Orders", orderId, {
        order_status: "preparing",
      });
      await window.wrsmsDB.logAudit(
        "ORDER_PREPARED",
        "Orders",
        orderId,
        `Delivery order ${order.order_number} preparation completed; marked Ready for Dispatch.`,
      );
      this.showToast(
        `Order ${order.order_number} prepared! Now ready for Delivery Trip dispatch.`,
        "success",
      );
    } else {
      await window.wrsmsDB.update("Orders", orderId, {
        order_status: "completed",
      });
      await window.wrsmsDB.logAudit(
        "ORDER_COMPLETED",
        "Orders",
        orderId,
        `Walk-in order ${order.order_number} completed.`,
      );
      this.showToast(`Order ${order.order_number} marked completed.`, "success");
    }
    await this.renderOrdersTable();
    await this.renderDashboard();
    if (this.currentView === "reports") {
      await this.generateReport();
    }
  }


  // =========================================================================
  // 5. PRODUCTS & PRICING CONTROLLER (FR-PROD)
  // =========================================================================
  async renderProductsTable() {
    const products = await window.wrsmsDB.getAll("Products");
    const tbody = document.getElementById("products-table-body");

    tbody.innerHTML = products
      .map(
        (p) => `
      <tr>
        <td><strong>#${p.product_id}</strong></td>
        <td><strong>${p.name}</strong></td>
        <td>${p.category}</td>
        <td>${p.unit}</td>
        <td><strong>${Currency.formatPHP(p.unit_price)}</strong></td>
        <td>${p.tracks_stock ? '<span class="badge badge-success">Yes</span>' : '<span class="badge badge-neutral">No</span>'}</td>
        <td>${p.minimum_stock || 0}</td>
        <td>
          <span class="badge ${p.is_active ? "badge-success" : "badge-danger"}">
            ${p.is_active ? "Active" : "Inactive"}
          </span>
        </td>
        <td>
          <div style="display: flex; gap: 6px;">
            <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.editProductModal(${p.product_id})">Edit</button>
            ${p.is_active ? `<button class="btn btn-danger btn-sm" onclick="window.wrsmsApp.deactivateProduct(${p.product_id})">Deactivate</button>` : ""}
          </div>
        </td>
      </tr>
    `,
      )
      .join("");
  }

  editProductModal(productId) {
    window.wrsmsDB.getById("Products", productId).then((p) => {
      if (!p) return;
      document.getElementById("modal-product-title").textContent =
        "Edit Product";
      document.getElementById("prod-id").value = p.product_id;
      document.getElementById("prod-name").value = p.name;
      document.getElementById("prod-category").value = p.category;
      document.getElementById("prod-unit").value = p.unit;
      document.getElementById("prod-price").value = Currency.toPesos(
        p.unit_price,
      );
      document.getElementById("prod-deposit").value = Currency.toPesos(p.container_deposit);
      document.getElementById("prod-min-stock").value = p.minimum_stock;
      document.getElementById("prod-tracks-stock").value = p.tracks_stock
        ? "1"
        : "0";
      document.getElementById("prod-active").value = p.is_active ? "1" : "0";
      this.openModal("modal-product");
    });
  }

  async saveProduct() {
    const id = document.getElementById("prod-id").value;
    const name = document.getElementById("prod-name").value.trim();
    const category = document.getElementById("prod-category").value;
    const unit = document.getElementById("prod-unit").value.trim();
    const priceInput = document.getElementById("prod-price");
    const pricePesos = Number(priceInput.value);
    const depositInput = document.getElementById("prod-deposit");
    const deposit = Currency.toCentavos(depositInput.value);
    if (!depositInput.checkValidity() || !Number.isSafeInteger(deposit)) throw new Error("Enter a valid container deposit.");
    const minStock =
      Number(document.getElementById("prod-min-stock").value) || 0;
    const tracksStock = Number(
      document.getElementById("prod-tracks-stock").value,
    );
    const isActive = Number(document.getElementById("prod-active").value);

    if (!name || !unit || !priceInput.value.trim() || !priceInput.checkValidity() ||
        !Number.isSafeInteger(Currency.toCentavos(pricePesos)) || pricePesos < 0 ||
        !Number.isSafeInteger(minStock) || minStock < 0) {
      this.showToast(
        "Please provide valid product details and non-negative price (FR-PROD-03).",
        "danger",
      );
      return;
    }

    const priceCentavos = Currency.toCentavos(pricePesos);

    if (id) {
      // Edit existing product
      const existing = await window.wrsmsDB.getById("Products", id);
      await window.wrsmsDB.update("Products", id, {
        name,
        category,
        unit,
        unit_price: priceCentavos,
        container_deposit: deposit,
        minimum_stock: minStock,
        tracks_stock: tracksStock,
        is_active: isActive,
      });

      await window.wrsmsDB.logAudit(
        "PRODUCT_UPDATE",
        "Products",
        id,
        "Administrator updated product information",
        existing,
        { name, unit_price: priceCentavos, is_active: isActive },
      );
      this.showToast("Product updated successfully.", "success");
    } else {
      // Add new product
      const newProd = await window.wrsmsDB.insert("Products", {
        name,
        category,
        unit,
        unit_price: priceCentavos,
        container_deposit: deposit,
        minimum_stock: minStock,
        tracks_stock: tracksStock,
        is_active: isActive,
      });

      await window.wrsmsDB.logAudit(
        "PRODUCT_CREATE",
        "Products",
        newProd.product_id,
        "Administrator registered new product in catalog",
      );
      this.showToast("New product added to catalog.", "success");
    }

    this.closeModal("modal-product");
    await this.renderProductsTable();
    await this.renderPOSCatalog();
    await this.renderInventoryView();
    await this.renderDashboard();
  }

  deactivateProduct(id) {
    this.openConfirmation(
      "Deactivate Product",
      "Deactivate this record and keep its history?",
      true,
      async (reason) => {
        await window.wrsmsDB.transaction(async db => {
          const record = await db.getById("Products", id);
          if (!record?.is_active) throw new Error("This record is already inactive or unavailable.");
          await db.update("Products", id, { is_active: 0 });
          await db.logAudit("PRODUCT_DEACTIVATED", "Products", id, reason,
            { is_active: 1 }, { is_active: 0 });
        });
        this.showToast("Product deactivated.", "success");
        await this.renderProductsTable();
        await this.renderPOSCatalog();
        await this.renderInventoryView();
        await this.renderDashboard();
      },
    );
  }

  // =========================================================================
  // 6. CUSTOMERS & LEDGERS CONTROLLER (FR-CUST)
  // =========================================================================
  async renderCustomersTable() {
    const customers = await window.wrsmsDB.getAll("Customers");
    const tbody = document.getElementById("customers-table-body");
    const search = document.getElementById("customer-search").value.trim().toLowerCase();
    const ledger = await window.wrsmsDB.getAll("Customer_Account_Ledger");

    let html = "";
    for (const c of customers) {
      if (search && ![c.full_name, c.phone, c.address, c.landmark].some(field => field?.toLowerCase().includes(search))) continue;
      const balance = this.accountBalance(ledger.filter(entry => entry.customer_id === c.customer_id));
      const heldContainers = await window.wrsmsDB.getCustomerContainerBalance(
        c.customer_id,
      );

      html += `
        <tr>
          <td><strong>${c.full_name}</strong></td>
          <td><span class="badge badge-neutral">${c.customer_type}</span></td>
          <td>${c.phone || "-"}</td>
          <td>${c.address} ${c.landmark ? `<br><small style="color: var(--text-muted);">${c.landmark}</small>` : ""}</td>
          <td>${c.is_active ? "Active" : "Inactive"}</td>
          <td><span class="badge ${heldContainers > 0 ? "badge-warning" : "badge-neutral"}">${heldContainers} unit(s)</span></td>
          <td>
            <div style="display: flex; gap: 6px;">
              ${balance > 0 ? `<button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.collectAccountCash(${c.customer_id})">Collect ${Currency.formatPHP(balance)}</button>` : ""}
              <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.editCustomerModal(${c.customer_id})">Edit</button>
              ${c.is_active ? `<button class="btn btn-danger btn-sm" onclick="window.wrsmsApp.deactivateCustomer(${c.customer_id})">Deactivate</button>` : ""}
            </div>
          </td>
        </tr>
      `;
    }
    tbody.innerHTML =
      html ||
      '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No customer profiles registered.</td></tr>';
  }

  accountBalance(entries) {
    return entries.reduce((sum, entry) => sum + entry.debit_amount - entry.credit_amount, 0);
  }

  async collectAccountCash(customerId) {
    const raw = window.prompt("Enter the physical cash received in PHP. Collections apply to the oldest outstanding charges first.");
    if (raw === null) return;
    const amount = Currency.toCentavos(raw);
    if (!/^d+(.d{1,2})?$/.test(raw.trim()) || !Number.isSafeInteger(amount) || amount <= 0) {
      this.showToast("Enter a positive cash amount with up to two decimal places.", "danger");
      return;
    }
    try {
      await window.wrsmsDB.transaction(async db => {
        const ledger = (await db.getAll("Customer_Account_Ledger")).filter(entry => entry.customer_id === customerId);
        if (amount > this.accountBalance(ledger)) throw new Error("Collection exceeds the customer balance.");
        let remaining = amount;
        const now = DateTimeUtil.nowISO();
        const balances = new Map();
        for (const entry of ledger) {
          balances.set(entry.order_id, (balances.get(entry.order_id) ?? 0) + entry.debit_amount - entry.credit_amount);
        }
        for (const [orderId, balance] of balances) {
          if (!remaining) break;
          if (!orderId || balance <= 0) continue;
          const applied = Math.min(balance, remaining);
          await db.insert("Customer_Account_Ledger", { customer_id: customerId, order_id: orderId,
            entry_type: "cash_collection", debit_amount: 0, credit_amount: applied,
            entry_date: now, notes: "Physical cash collected at the counter" });
          await db.insert("Payments", { customer_id: customerId, order_id: orderId,
            transaction_type: "account_collection", amount: applied, cash_tendered: applied,
            change_due: 0, received_at: now, reference_note: "Customer account cash collection" });
          remaining -= applied;
        }
        if (remaining) throw new Error("The balance could not be allocated to outstanding orders.");
      });
      this.showToast("Cash collection recorded.", "success");
      await this.renderCustomersTable();
      await this.renderDashboard();
    } catch (error) {
      this.showToast(error.message, "danger");
    }
  }

  async editCustomerModal(customerId) {
    const c = await window.wrsmsDB.getById("Customers", customerId);
    if (!c) return;
    document.getElementById("modal-customer-title").textContent =
      "Edit Customer Profile";
    document.getElementById("cust-id").value = c.customer_id;
    document.getElementById("cust-name").value = c.full_name;
    document.getElementById("cust-phone").value = c.phone || "";
    document.getElementById("cust-type").value =
      c.customer_type || "Household";
    document.getElementById("cust-address").value = c.address;
    document.getElementById("cust-landmark").value = c.landmark || "";
    const held = await window.wrsmsDB.getCustomerContainerBalance(c.customer_id);
    document.getElementById("cust-containers-held").value = held;
    document.getElementById("cust-credit-limit").value = (c.credit_limit / 100).toFixed(2);
    document.getElementById("cust-active").value = c.is_active ? "1" : "0";
    this.openModal("modal-customer");
  }

  async saveCustomer() {
    const id = document.getElementById("cust-id").value;
    const limitInput = document.getElementById("cust-credit-limit");
    const creditLimit = Currency.toCentavos(limitInput.value);
    if (!limitInput.checkValidity() || !Number.isSafeInteger(creditLimit)) throw new Error("Enter a valid credit limit.");
    const fullName = document.getElementById("cust-name").value.trim();
    const phone = document.getElementById("cust-phone").value.trim();
    const type = document.getElementById("cust-type").value;
    const address = document.getElementById("cust-address").value.trim();
    const landmark = document.getElementById("cust-landmark").value.trim();
    const heldInput = document.getElementById("cust-containers-held");
    const containersHeld = Number(heldInput.value);
    if (!heldInput.checkValidity() || !Number.isSafeInteger(containersHeld) || containersHeld < 0) {
      throw new Error("Enter a non-negative whole number for containers held.");
    }
    const isActive = Number(document.getElementById("cust-active").value);

    if (!fullName || !address) {
      this.showToast(
        "Customer name and delivery address are required.",
        "danger",
      );
      return;
    }


    let savedCustId = null;
    if (id) {
      await window.wrsmsDB.update("Customers", Number(id), {
        full_name: fullName,
        phone,
        customer_type: type,
        credit_limit: creditLimit,
        address,
        landmark,
        is_active: isActive,
      });
      savedCustId = Number(id);
      this.showToast("Customer profile updated.", "success");
    } else {
      const rec = await window.wrsmsDB.insert("Customers", {
        full_name: fullName,
        phone,
        customer_type: type,
        credit_limit: creditLimit,
        address,
        landmark,
        is_active: isActive,
        created_at: DateTimeUtil.nowISO(),
      });
      savedCustId = rec.customer_id;
      this.showToast("New customer registered.", "success");
    }

    // Sync Customer-Held Containers (FR-CUST / FR-INV-02)
    if (savedCustId) {
      const currentHeld =
        await window.wrsmsDB.getCustomerContainerBalance(savedCustId);
      const deltaHeld = containersHeld - currentHeld;
      if (deltaHeld !== 0) {
        await window.wrsmsDB.insert("Container_Ledger", {
          customer_id: savedCustId,
          order_id: null,
          movement_type: "manual_adjustment",
          qty_issued: deltaHeld > 0 ? deltaHeld : 0,
          qty_returned: deltaHeld < 0 ? -deltaHeld : 0,
          deposit_amount: 0,
          notes: `Customer profile container adjustment: updated to ${containersHeld} held`,
          entry_date: DateTimeUtil.nowISO(),
        });
      }
    }

    this.closeModal("modal-customer");
    await this.renderCustomersTable();
    await this.populatePOSCustomerDropdown(savedCustId);
    await this.renderInventoryView();
    await this.renderDashboard();
  }

  deactivateCustomer(id) {
    this.openConfirmation(
      "Deactivate Customer",
      "Deactivate this record and keep its history?",
      true,
      async (reason) => {
        await window.wrsmsDB.transaction(async db => {
          const record = await db.getById("Customers", id);
          if (!record?.is_active) throw new Error("This record is already inactive or unavailable.");
          await db.update("Customers", id, { is_active: 0 });
          await db.logAudit("CUSTOMER_DEACTIVATED", "Customers", id, reason,
            { is_active: 1 }, { is_active: 0 });
        });
        this.showToast("Customer deactivated.", "success");
        await this.renderCustomersTable();
        await this.populatePOSCustomerDropdown();
      },
    );
  }

  // =========================================================================
  // 7. INVENTORY & REUSABLE CONTAINERS (FR-INV)
  // =========================================================================
  async renderInventoryView() {
    const cStats = await window.wrsmsDB.getContainerStats();
    document.getElementById("inv-cnt-filled").textContent =
      cStats.filledAvailable;
    document.getElementById("inv-cnt-empty").textContent =
      cStats.emptyAtStation;
    document.getElementById("inv-cnt-held").textContent = cStats.customerHeld;
    document.getElementById("inv-cnt-damaged").textContent = cStats.damaged;
    document.getElementById("inv-cnt-lost").textContent = cStats.lost;

    // Tracked Products Table
    const products = await window.wrsmsDB.getAll("Products");
    const tracked = products.filter((p) => p.tracks_stock && p.is_active);

    const stockTbody = document.getElementById("inventory-stock-table-body");
    let stockHtml = "";
    for (const p of tracked) {
      const stock = await window.wrsmsDB.getProductStock(p.product_id);
      const isLow = stock <= (p.minimum_stock || 0);

      stockHtml += `
        <tr>
          <td><strong>${p.name}</strong></td>
          <td>${p.category}</td>
          <td>${p.unit}</td>
          <td><strong style="font-size: 14px; color: ${isLow ? "#dc2626" : "var(--text-main)"};">${stock}</strong></td>
          <td>${p.minimum_stock}</td>
          <td>
            <span class="badge ${isLow ? "badge-danger" : "badge-success"}">
              ${isLow ? "Low Stock Warning" : "Adequate"}
            </span>
          </td>
        </tr>
      `;
    }
    stockTbody.innerHTML =
      stockHtml ||
      '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No tracked items.</td></tr>';

    // Stock Movements History (Traceable log)
    const movements = await window.wrsmsDB.getAll("Inventory_Movements");
    const moveTbody = document.getElementById("inventory-movements-table-body");
    const recentMovements = [...movements].reverse().slice(0, 15);

    moveTbody.innerHTML = recentMovements
      .map((m) => {
        const prod = products.find((p) => p.product_id === m.product_id);
        const prodName = prod ? prod.name : `Product #${m.product_id}`;
        return `
        <tr>
          <td>${DateTimeUtil.formatDateTime(m.created_at)}</td>
          <td>${prodName}</td>
          <td><span class="badge badge-neutral">${m.movement_type}</span></td>
          <td><strong>${m.quantity}</strong></td>
          <td>${m.related_order_id ? `#${m.related_order_id}` : "-"}</td>
          <td>${m.reason || "-"}</td>
        </tr>
      `;
      })
      .join("");
  }

  // Record Refilling Production (Empty -> Filled)
  async openRefillModal() {
    const products = await window.wrsmsDB.getAll("Products");
    const refillProds = products.filter(
      (p) =>
        (p.category || "").toLowerCase() === "refill" &&
        (p.is_active == 1 || p.is_active === true),
    );

    const sel = document.getElementById("refill-product-select");
    sel.innerHTML = refillProds
      .map((p) => `<option value="${p.product_id}">${p.name} (${p.unit})</option>`)
      .join("");
    document.getElementById("refill-qty").value = "20";
    document.getElementById("refill-notes").value = "";
    this.openModal("modal-refill");
  }

  async recordRefillProduction() {
    const productId = Number(
      document.getElementById("refill-product-select").value,
    );
    const qty = Number(document.getElementById("refill-qty").value);
    const notes =
      document.getElementById("refill-notes").value.trim() ||
      "Daily production batch filling";

    if (!productId || !Number.isSafeInteger(qty) || qty <= 0) {
      throw new Error("Enter a positive whole production quantity.");
    }

    await window.wrsmsDB.transaction(async db => {
      const product = await db.getById("Products", productId);
      if (!product?.is_active || !product.tracks_stock || product.category !== "Refill") {
        throw new Error("Select an active, stock-tracked refill product.");
      }
      const { emptyAtStation } = await db.getContainerStats();
      if (emptyAtStation < qty) throw new Error("Only " + emptyAtStation + " empty containers are available.");
      const previousStock = await db.getProductStock(productId);
      const movement = await db.insert("Inventory_Movements", {
        product_id: productId,
        movement_type: "production_refill",
        quantity: qty,
        related_order_id: null,
        reason: notes,
        created_at: DateTimeUtil.nowISO(),
        admin_id: 1,
      });
      await db.logAudit("STOCK_PRODUCTION", "Inventory_Movements", movement.movement_id, notes,
        { filled: previousStock, empty: emptyAtStation },
        { filled: previousStock + qty, empty: emptyAtStation - qty });
    });

    this.showToast(
      `Recorded production of ${qty} filled water containers!`,
      "success",
    );
    this.closeModal("modal-refill");
    await this.renderInventoryView();
    await this.renderDashboard();
  }

  // Edit 5-Gallon Container Inventory (FR-INV-02)
  async openEditContainersModal() {
    const cStats = await window.wrsmsDB.getContainerStats();
    document.getElementById("edit-cnt-empty").value = cStats.emptyAtStation;
    document.getElementById("edit-cnt-held").value = cStats.customerHeld;
    document.getElementById("edit-cnt-damaged").value = cStats.damaged;
    document.getElementById("edit-cnt-reason").value = "";
    this.openModal("modal-edit-containers");
  }

  async saveEditContainers() {
    const emptyVal = Number(document.getElementById("edit-cnt-empty").value);
    const heldVal = Number(document.getElementById("edit-cnt-held").value);
    const damagedVal = Number(document.getElementById("edit-cnt-damaged").value);
    const reason = document.getElementById("edit-cnt-reason").value.trim();

    if (
      !Number.isSafeInteger(emptyVal) ||
      emptyVal < 0 ||
      !Number.isSafeInteger(heldVal) ||
      heldVal < 0 ||
      !Number.isSafeInteger(damagedVal) ||
      damagedVal < 0 ||
      !reason
    ) {
      this.showToast(
        "Please enter non-negative numbers for all container counts and a mandatory reason.",
        "danger",
      );
      return;
    }

    await window.wrsmsDB.transaction(async db => {
      const cStats = await db.getContainerStats();
      const product = (await db.getAll("Products")).find(row => row.category === "Refill" && row.tracks_stock);
      if (!product) throw new Error("A stock-tracked refill product is required.");
      const deltaEmpty = emptyVal - cStats.emptyAtStation;
      const deltaHeld = heldVal - cStats.customerHeld;
      const deltaDamaged = damagedVal - cStats.damaged;

      if (deltaEmpty !== 0) {
        await db.insert("Inventory_Movements", {
          product_id: product.product_id,
          movement_type: deltaEmpty > 0 ? "empty_manual_add" : "empty_manual_sub",
          quantity: Math.abs(deltaEmpty),
          related_order_id: null,
          reason: `Empty containers adjustment: ${reason}`,
          created_at: DateTimeUtil.nowISO(),
          admin_id: 1,
        });
      }

      if (deltaHeld !== 0) {
        await db.insert("Container_Ledger", {
          customer_id: null,
          order_id: null,
          movement_type: "held_adjustment",
          qty_issued: deltaHeld > 0 ? deltaHeld : 0,
          qty_returned: deltaHeld < 0 ? -deltaHeld : 0,
          deposit_amount: 0,
          entry_date: DateTimeUtil.nowISO(),
          notes: `Station-wide customer held container reconciliation (${reason})`,
        });
      }

      if (deltaDamaged !== 0) {
        await db.insert("Inventory_Movements", {
          product_id: product.product_id,
          movement_type: deltaDamaged > 0 ? "container_damage" : "damage_reversal",
          quantity: Math.abs(deltaDamaged),
          related_order_id: null,
          reason: `Damaged container adjustment: ${reason}`,
          created_at: DateTimeUtil.nowISO(),
          admin_id: 1,
        });
      }

      await db.logAudit(
        "CONTAINER_ADJUSTMENT",
        "Container_Ledger",
        null,
        reason,
        { empty: cStats.emptyAtStation, held: cStats.customerHeld, damaged: cStats.damaged },
        { empty: emptyVal, held: heldVal, damaged: damagedVal },
      );
    });

    this.showToast("Container inventory updated successfully.", "success");
    this.closeModal("modal-edit-containers");
    await this.renderInventoryView();
    await this.renderDashboard();
  }

  // Manual Stock Adjustment with Mandatory Reason (FR-INV-07)
  async openStockAdjustModal() {
    const products = await window.wrsmsDB.getAll("Products");
    const sel = document.getElementById("adjust-product-select");
    sel.innerHTML = products
      .filter((p) => p.tracks_stock && p.is_active)
      .map(
        (p) => `
      <option value="${p.product_id}">${p.name} (${p.unit})</option>
    `,
      )
      .join("");
    document.getElementById("adjust-qty").value = "1";
    document.getElementById("adjust-reason").value = "";
    this.openModal("modal-stock-adjust");
  }

  async submitStockAdjustment() {
    const productId = Number(
      document.getElementById("adjust-product-select").value,
    );
    const adjustType = document.getElementById("adjust-type").value;
    const quantity = Number(document.getElementById("adjust-qty").value);
    const reason = document.getElementById("adjust-reason").value.trim();
    if (!["manual_add", "manual_subtract", "damage", "loss"].includes(adjustType)) throw new Error("Select a stock adjustment action.");
    if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0 || !reason) {
      throw new Error("Enter a positive whole quantity and a reason.");
    }

    const saved = await window.wrsmsDB.transaction(async db => {
      const product = await db.getById("Products", productId);
      if (!product?.tracks_stock || !product.is_active) throw new Error("Select an active stock item.");
      const currentStock = await db.getProductStock(productId);
      const reducesStock = ["manual_subtract", "damage", "loss"].includes(adjustType);
      const newStock = reducesStock ? currentStock - quantity : currentStock + quantity;
      if (newStock < 0) throw new Error("Adjustment exceeds available stock (" + currentStock + " units).");
      const movement = await db.insert("Inventory_Movements", {
        product_id: productId,
        movement_type: adjustType,
        quantity,
        reason,
        created_at: DateTimeUtil.nowISO(),
        admin_id: 1,
      });
      await db.logAudit("STOCK_ADJUSTMENT", "Inventory_Movements", movement.movement_id,
        reason, { stock: currentStock }, { stock: newStock, adjustedQuantity: quantity });
      return true;
    });
    if (!saved) return;

    this.showToast("Stock adjustment recorded and logged.", "success");
    this.closeModal("modal-stock-adjust");
    await this.renderInventoryView();
    await this.renderDashboard();
  }

  // =========================================================================
  // 8. DELIVERY DISPATCH & COD TRIPS (FR-DEL)
  // =========================================================================
  async renderDeliveryView() {
    const riders = await window.wrsmsDB.getAll("Delivery_Riders");
    const trips = await window.wrsmsDB.getAll("Delivery_Trips");
    const allTripOrders = await window.wrsmsDB.getAll("Delivery_Trip_Orders");
    const allOrders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const activeCustIds = new Set(customers.map((c) => c.customer_id));

    // Riders Table
    const ridersTbody = document.getElementById("delivery-riders-table-body");
    ridersTbody.innerHTML =
      riders
        .map(
          (r) => `
      <tr>
        <td><strong>${r.full_name}</strong></td>
        <td>${r.phone || "-"}</td>
        <td>${r.notes || "-"}</td>
        <td><span class="badge ${r.is_active ? "badge-success" : "badge-neutral"}">${r.is_active ? "Active" : "Inactive"}</span></td>
        <td>
          <div style="display: flex; gap: 6px;">
            <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.editRiderModal(${r.rider_id})">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="window.wrsmsApp.deleteRider(${r.rider_id})">Delete</button>
          </div>
        </td>
      </tr>
    `,
        )
        .join("") ||
      '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No delivery riders registered.</td></tr>';

    // Filter and clean up empty or invalid delivery trips
    const validTrips = [];
    for (const t of trips) {
      const tripOrderLinks = allTripOrders.filter((to) => to.trip_id === t.trip_id);
      const validOrders = tripOrderLinks
        .map((to) => allOrders.find((o) => o.order_id === to.order_id))
        .filter((o) => {
          if (!o) return false;
          if (["cancelled", "voided"].includes(o.order_status)) return false;
          if (o.customer_id && !activeCustIds.has(o.customer_id)) return false;

          return true;
        });

      validTrips.push({ trip: t, orders: validOrders });
    }

    // Trips Table
    const tripsTbody = document.getElementById("delivery-trips-table-body");
    if (validTrips.length === 0) {
      tripsTbody.innerHTML =
        '<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">No delivery trips dispatched yet.</td></tr>';
      return;
    }

    tripsTbody.innerHTML = [...validTrips]
      .reverse()
      .map(({ trip: t, orders: myOrders }) => {
        const rider = riders.find((r) => r.rider_id === t.rider_id);
        const riderName = rider ? rider.full_name : `Rider #${t.rider_id}`;

        const statusBadge =
          t.trip_status === "reconciled" ? "badge-success" : "badge-warning";

        let liveExpectedCod = 0;
        let paidCount = 0;
        for (const o of myOrders) {
          if (o.payment_status !== "unpaid_pending_cod") {
            paidCount++;
          } else {
            liveExpectedCod += o.total_amount || 0;
          }
        }

        const isAllPaid = myOrders.length > 0 && paidCount === myOrders.length;
        const codDue =
          t.trip_status === "reconciled"
            ? Number(t.expected_cod) || 0
            : liveExpectedCod;

        const codDisplay = isAllPaid
          ? `<strong style="color: var(--success);">${Currency.formatPHP(0)}</strong> <span class="badge badge-success" style="font-size: 10px; margin-left: 2px;">No COD Due</span>`
          : paidCount > 0
            ? `<strong>${Currency.formatPHP(codDue)}</strong> <span class="badge badge-warning" style="font-size: 10px; margin-left: 2px;">${paidCount}/${myOrders.length} Paid</span>`
            : `<strong>${Currency.formatPHP(codDue)}</strong>`;

        return `
        <tr>
          <td><strong>TRIP-#${t.trip_id}</strong></td>
          <td>${riderName}</td>
          <td>${DateTimeUtil.formatDateTime(t.dispatch_time)}</td>
          <td>${codDisplay}</td>
          <td>${t.trip_status === "reconciled" ? Currency.formatPHP(t.actual_remittance) : "-"}</td>
          <td>${t.variance ? Currency.formatPHP(t.variance) : "₱0.00"}</td>
          <td><span class="badge ${statusBadge}">${t.trip_status}</span>${t.returned_containers == null ? "" : `<br><small>Returned: ${t.returned_containers} · Unreturned: ${t.unreturned_containers} · Damaged: ${t.damaged_containers}</small>`}</td>
          <td>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.printTripManifest(${t.trip_id})">Manifest</button>
              ${
                t.trip_status === "dispatched"
                  ? `
                <button class="btn btn-primary btn-sm" onclick="window.wrsmsApp.openReconcileTripModal(${t.trip_id})">${isAllPaid ? "Complete Trip" : "Reconcile COD"}</button>
              `
                  : ""
              }
            </div>
          </td>
        </tr>
      `;
      })
      .join("");
  }

  // Delivery Riders CRUD (FR-DEL-01)
  openRiderModal(preselectedFromDispatch = false) {
    this.riderAddedFromDispatch = preselectedFromDispatch;
    document.getElementById("rider-id").value = "";
    document.getElementById("rider-name").value = "";
    document.getElementById("rider-phone").value = "";
    document.getElementById("rider-notes").value = "";
    document.getElementById("rider-active").value = "1";
    document.getElementById("modal-rider-title").textContent =
      "Add Delivery Rider Contact";
    document.getElementById("btn-save-rider").textContent =
      "Save Rider Contact";
    this.openModal("modal-rider");
  }

  async editRiderModal(riderId) {
    const rider = await window.wrsmsDB.getById("Delivery_Riders", riderId);
    if (!rider) return;

    this.riderAddedFromDispatch = false;
    document.getElementById("rider-id").value = rider.rider_id;
    document.getElementById("rider-name").value = rider.full_name;
    document.getElementById("rider-phone").value = rider.phone || "";
    document.getElementById("rider-notes").value = rider.notes || "";
    document.getElementById("rider-active").value = rider.is_active ? "1" : "0";
    document.getElementById("modal-rider-title").textContent =
      "Edit Delivery Rider Contact";
    document.getElementById("btn-save-rider").textContent =
      "Update Rider Contact";
    this.openModal("modal-rider");
  }

  async saveRider() {
    const riderId = document.getElementById("rider-id").value;
    const fullName = document.getElementById("rider-name").value.trim();
    const phone = document.getElementById("rider-phone").value.trim();
    const notes = document.getElementById("rider-notes").value.trim();
    const isActive = Number(document.getElementById("rider-active").value);

    if (!fullName || !phone) {
      this.showToast(
        "Rider full name and contact phone number are required.",
        "danger",
      );
      return;
    }

    let savedRiderId = null;
    if (riderId) {
      await window.wrsmsDB.update("Delivery_Riders", Number(riderId), {
        full_name: fullName,
        phone,
        notes,
        is_active: isActive,
      });
      savedRiderId = Number(riderId);
      await window.wrsmsDB.logAudit(
        "RIDER_UPDATED",
        "Delivery_Riders",
        fullName,
        `Rider profile updated (${phone})`,
      );
      this.showToast("Delivery rider contact updated.", "success");
    } else {
      const rec = await window.wrsmsDB.insert("Delivery_Riders", {
        full_name: fullName,
        phone,
        notes,
        is_active: isActive,
      });
      savedRiderId = rec.rider_id;
      await window.wrsmsDB.logAudit(
        "RIDER_CREATED",
        "Delivery_Riders",
        fullName,
        `New delivery rider added (${phone})`,
      );
      this.showToast("New delivery rider registered.", "success");
    }

    this.closeModal("modal-rider");
    await this.renderDeliveryView();

    // If trip modal is active, update dropdown
    const tripRiderSelect = document.getElementById("trip-rider-select");
    if (tripRiderSelect) {
      const riders = await window.wrsmsDB.getAll("Delivery_Riders");
      tripRiderSelect.innerHTML = riders
        .filter((r) => r.is_active)
        .map(
          (r) => `
        <option value="${r.rider_id}">${r.full_name}</option>
      `,
        )
        .join("");
      if (savedRiderId) {
        tripRiderSelect.value = String(savedRiderId);
      }
    }
  }

  deleteRider(riderId) {
    this.openConfirmation(
      "Delete Delivery Rider Contact",
      "Are you sure you want to delete this delivery rider contact record? This will be recorded in the system audit trail.",
      true,
      async (reason) => {
        const rider = await window.wrsmsDB.getById("Delivery_Riders", riderId);
        await window.wrsmsDB.delete("Delivery_Riders", riderId);
        await window.wrsmsDB.logAudit(
          "RIDER_DELETED",
          "Delivery_Riders",
          rider ? rider.full_name : String(riderId),
          `Delivery rider deleted. Reason: ${reason || "Admin deletion"}`,
        );
        this.showToast("Delivery rider contact deleted.", "info");
        await this.renderDeliveryView();

        const tripRiderSelect = document.getElementById("trip-rider-select");
        if (tripRiderSelect) {
          const riders = await window.wrsmsDB.getAll("Delivery_Riders");
          tripRiderSelect.innerHTML = riders
            .filter((r) => r.is_active)
            .map(
              (r) => `
            <option value="${r.rider_id}">${r.full_name}</option>
          `,
            )
            .join("");
        }
      },
    );
  }

  // Create Delivery Trip Batch Modal (FR-DEL-02)
  async openCreateTripModal() {
    const riders = await window.wrsmsDB.getAll("Delivery_Riders");
    const orders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");

    const riderSel = document.getElementById("trip-rider-select");
    riderSel.innerHTML = riders
      .filter((r) => r.is_active)
      .map(
        (r) => `
      <option value="${r.rider_id}">${r.full_name}</option>
    `,
      )
      .join("");

    // Eligible Delivery Orders: Only orders marked "Ready for Dispatch" with valid customer & ledger charge
    const activeCustIds = new Set(customers.map((c) => c.customer_id));

    const eligibleOrders = orders.filter((o) => {
      if (o.order_type !== "Delivery" || o.order_status !== "preparing") return false;
      if (o.customer_id && !activeCustIds.has(o.customer_id)) return false;

      return true;
    });

    const list = document.getElementById("trip-orders-selector-list");
    if (eligibleOrders.length === 0) {
      list.innerHTML =
        '<div style="color: var(--text-muted); padding: 12px; text-align: center;">No delivery orders ready for dispatch. Click &quot;Complete&quot; on orders in Orders History once preparation is done to make them available here.</div>';
    } else {
      list.innerHTML = eligibleOrders
        .map((o) => {
          let custName = "Walk-In Guest";
          let addr = "";
          let phone = "";
          if (o.customer_id) {
            const c = customers.find((x) => x.customer_id === o.customer_id);
            if (c) {
              custName = c.full_name;
              addr = `${c.address} (${c.landmark || "No landmark"})`;
              phone = c.phone ? ` &bull; 📞 ${c.phone}` : "";
            }
          }
          const isPaid = o.payment_status !== "unpaid_pending_cod";
          const codDue = isPaid ? 0 : o.total_amount;
          const statusBadge = o.payment_status === "on_account"
            ? '<span class="badge badge-neutral">On Account</span>'
            : isPaid
            ? '<span class="badge badge-success" style="font-size: 10.5px; padding: 2px 6px;">Paid</span>'
            : '<span class="badge badge-warning" style="font-size: 10.5px; padding: 2px 6px;">Unpaid (COD Due)</span>';

          return `
          <div style="display: flex; align-items: center; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--border-color);">
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer;">
              <input type="checkbox" class="trip-order-checkbox" value="${o.order_id}" data-total="${o.total_amount}" data-cod="${codDue}">
              <span><strong>${o.order_number}</strong> &bull; 👤 ${custName}${phone} &bull; <small style="color: var(--text-muted);">${addr}</small> &bull; ${statusBadge}</span>
            </label>
            <div style="text-align: right;">
              <strong>${Currency.formatPHP(o.total_amount)}</strong>
              ${isPaid ? '<div style="font-size: 11px; color: var(--success);">(₱0 COD)</div>' : '<div style="font-size: 11px; color: var(--text-muted);">(COD: ' + Currency.formatPHP(codDue) + ')</div>'}
            </div>
          </div>
        `;
        })
        .join("");
    }

    this.openModal("modal-trip-create");
  }

  async submitCreateTrip() {
    const riderId = Number(document.getElementById("trip-rider-select").value);
    const notes =
      document.getElementById("trip-notes").value.trim() ||
      "Standard route trip dispatch";

    const checkedBoxes = document.querySelectorAll(
      ".trip-order-checkbox:checked",
    );
    if (checkedBoxes.length === 0) {
      this.showToast(
        "Please select at least one delivery order to dispatch.",
        "warning",
      );
      return;
    }

    let expectedCod = 0;
    const orderIds = [];
    checkedBoxes.forEach((cb) => {
      orderIds.push(Number(cb.value));
      expectedCod += Number(cb.dataset.cod) || 0;
    });

    const trip = await window.wrsmsDB.transaction(async db => {
      const rider = await db.getById("Delivery_Riders", riderId);
      if (!rider?.is_active) throw new Error("Select an active rider.");
      for (const orderId of orderIds) {
        const order = await db.getById("Orders", orderId);
        if (order?.order_type !== "Delivery" || order.order_status !== "preparing") {
          throw new Error("A selected order is no longer ready for dispatch.");
        }
      }
      // 1. Create Trip
      const trip = await db.insert("Delivery_Trips", {
        rider_id: riderId,
        dispatch_time: DateTimeUtil.nowISO(),
        return_time: null,
        expected_cod: expectedCod,
        actual_remittance: 0,
        variance: 0,
        trip_status: "dispatched",
        notes: notes,
      });

      // 2. Link Orders & Update Order Status
      for (const oid of orderIds) {
        await db.insert("Delivery_Trip_Orders", {
          trip_id: trip.trip_id,
          order_id: oid,
          delivery_result: "dispatched",
          quantities_delivered: 0,
          empties_returned: 0,
          notes: "",
        });
        await db.update("Orders", oid, {
          order_status: "dispatched",
        });
      }

      await db.logAudit(
        "DELIVERY_DISPATCH",
        "Delivery_Trips",
        trip.trip_id,
        `Trip dispatched with ${orderIds.length} orders. Expected COD: ${Currency.formatPHP(expectedCod)}`,
      );
      return trip;
    });

    this.showToast(`Delivery Trip #${trip.trip_id} dispatched!`, "success");
    this.closeModal("modal-trip-create");
    await this.renderDeliveryView();
    await this.renderDashboard();
  }

  // Print Trip Manifest (FR-DEL-03)
  async printTripManifest(tripId) {
    const trip = await window.wrsmsDB.getById("Delivery_Trips", tripId);
    if (!trip) return;

    const rider = await window.wrsmsDB.getById(
      "Delivery_Riders",
      trip.rider_id,
    );
    const tripOrders = await window.wrsmsDB.getAll("Delivery_Trip_Orders");
    const myTripOrders = tripOrders.filter((to) => to.trip_id === trip.trip_id);

    const orders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const activeCustIds = new Set(customers.map((c) => c.customer_id));

    const validTripOrders = myTripOrders.filter((to) => {
      const o = orders.find((x) => x.order_id === to.order_id);
      if (!o) return false;
      if (["cancelled", "voided"].includes(o.order_status)) return false;
      if (o.customer_id && !activeCustIds.has(o.customer_id)) return false;

      return true;
    });

    if (validTripOrders.length === 0) {
      this.showToast("This delivery trip has no active associated orders.", "warning");
      return;
    }

    let manifestRows = "";
    let manifestExpectedCod = 0;
    for (const to of validTripOrders) {
      const o = orders.find((x) => x.order_id === to.order_id);
      if (!o) continue;
      const c = customers.find((x) => x.customer_id === o.customer_id);

      const isPaid = o.payment_status !== "unpaid_pending_cod";
      const codDue = isPaid ? 0 : o.total_amount;
      if (!isPaid) {
        manifestExpectedCod += codDue;
      }
      const codText = isPaid
        ? '<span style="color: var(--success); font-weight: bold;">₱0.00</span>'
        : `<strong style="color: #dc2626;">${Currency.formatPHP(codDue)}</strong>`;

      manifestRows += `
        <tr>
          <td><strong>${o.order_number}</strong></td>
          <td>${c ? c.full_name : "Guest"}</td>
          <td>${c ? `${c.address} (${c.landmark || ""})` : "-"}</td>
          <td>${c ? c.phone : "-"}</td>
          <td>${codText}</td>
        </tr>
      `;
    }

    const container = document.getElementById("manifest-print-container");
    container.innerHTML = `
      <div style="background: white; padding: 20px; font-family: sans-serif;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="margin-bottom: 4px;">AQUA NHOY WATER REFILLING STATION</h2>
          <h3 style="color: #0284c7; margin-bottom: 2px;">DELIVERY TRIP MANIFEST </h3>
          <p style="font-size: 13px; color: var(--text-muted);">Trip ID: #${trip.trip_id} &bull; Dispatch: ${DateTimeUtil.formatDateTime(trip.dispatch_time)}</p>
          <p style="font-size: 13px;"><strong>Assigned Rider:</strong> ${rider ? rider.full_name : "Rider"}</p>
        </div>
        <table class="data-table" style="margin-bottom: 20px; width: 100%;">
          <thead>
            <tr>
              <th>Order #</th>
              <th>Customer</th>
              <th>Address &amp; Landmark</th>
              <th>Phone</th>
              <th>COD Due</th>
            </tr>
          </thead>
          <tbody>
            ${manifestRows}
          </tbody>
        </table>
        <div style="display: flex; justify-content: space-between; font-size: 14px; font-weight: bold; padding: 12px; background: #f8fafc; border: 1px solid var(--border-color);">
          <span>Total Expected COD Remittance:</span>
          <span>${Currency.formatPHP(trip.trip_status === "reconciled" ? trip.actual_remittance : manifestExpectedCod)}</span>
        </div>
        <div style="margin-top: 40px; display: flex; justify-content: space-between; font-size: 12px;">
          <div>Rider Signature: _______________________</div>
          <div>Admin Dispatcher Signature: _______________________</div>
        </div>
      </div>
    `;

    this.openModal("modal-manifest");
  }

  // Reconcile Delivery Trip (FR-DEL-06, FR-DEL-07, FR-DEL-08)
  async getTripReconciliationOrders(db, tripId) {
    const links = (await db.getAll("Delivery_Trip_Orders"))
      .filter(link => link.trip_id === tripId && link.delivery_result === "dispatched");
    const payments = await db.getAll("Payments");
    const entries = [];
    for (const link of links) {
      const order = await db.getById("Orders", link.order_id);
      if (order?.order_status !== "dispatched") continue;
      const credited = payments
        .filter(row => row.order_id === order.order_id && row.transaction_type === "delivery_cod")
        .reduce((sum, row) => sum + row.amount, 0);
      const due = order.payment_status === "unpaid_pending_cod" ? Math.max(0, order.total_amount - credited) : 0;
      entries.push({ link, order, due });
    }
    return entries;
  }

  async openReconcileTripModal(tripId) {
    const db = window.wrsmsDB;
    const trip = await db.getById("Delivery_Trips", tripId);
    if (trip?.trip_status !== "dispatched") return;
    const rider = await db.getById("Delivery_Riders", trip.rider_id);
    const entries = await this.getTripReconciliationOrders(db, tripId);
    const field = id => document.getElementById(id);
    const rows = field("recon-order-outcomes");
    rows.replaceChildren();

    for (const { link, order, due } of entries) {
      const row = document.createElement("div");
      row.className = "form-group";
      row.dataset.linkId = link.trip_order_id;
      row.dataset.due = due;
      const name = document.createElement("strong");
      name.textContent = order.order_number;
      const outcome = document.createElement("select");
      outcome.className = "form-select";
      outcome.setAttribute("aria-label", order.order_number + " delivery outcome");
      for (const [value, label] of [["delivered", "Delivered"], ["failed", "Failed / reschedule"]]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        outcome.append(option);
      }
      outcome.onchange = updateVariance;
      row.append(name, outcome);
      rows.append(row);
    }

    const actual = field("recon-actual-remit");
    const expected = () => [...rows.children].reduce((sum, row) =>
      sum + (row.querySelector("select").value === "delivered" ? Number(row.dataset.due) : 0), 0);
    function updateVariance() {
      const cod = expected();
      field("recon-expected-cod").value = Currency.formatPHP(cod);
      const difference = Currency.toCentavos(actual.value) - cod;
      const label = difference > 0 ? "Over" : difference < 0 ? "Short" : "Balanced";
      field("recon-variance").value = Currency.formatPHP(difference) + " (" + label + ")";
    }
    field("recon-trip-id").value = tripId;
    field("recon-rider-name").value = rider?.full_name || "Rider";
    actual.value = Currency.toPesos(expected()).toFixed(2);
    actual.oninput = updateVariance;
    for (const id of ["recon-empties", "recon-unreturned", "recon-damaged"]) field(id).value = "0";
    field("recon-notes").value = "";
    updateVariance();
    this.openModal("modal-trip-reconcile");
  }

  async submitReconcileTrip() {
    const field = id => document.getElementById(id);
    const tripId = Number(field("recon-trip-id").value);
    const actual = field("recon-actual-remit");
    const containerFields = ["recon-empties", "recon-unreturned", "recon-damaged"].map(field);
    if (containerFields.some(input => !input.checkValidity() || !Number.isSafeInteger(Number(input.value)))) {
      throw new Error("Enter whole, non-negative counts for all three container outcomes.");
    }
    const [emptiesReturned, unreturnedContainers, damagedContainers] = containerFields.map(input => Number(input.value));
    const notes = field("recon-notes").value.trim();
    if (!actual.value || !actual.checkValidity() || !Number.isInteger(emptiesReturned) || emptiesReturned < 0) {
      throw new Error("Enter a valid cash amount and whole number of returned containers.");
    }
    const remitted = Currency.toCentavos(actual.value);
    const selections = new Map([...field("recon-order-outcomes").children].map(row => {
      const delivered = row.querySelector("select").value === "delivered";
      return [Number(row.dataset.linkId), { delivered, due: Number(row.dataset.due) }];
    }));

    await window.wrsmsDB.transaction(async db => {
      const trip = await db.getById("Delivery_Trips", tripId);
      if (trip?.trip_status !== "dispatched") throw new Error("This trip has already been closed.");
      const entries = await this.getTripReconciliationOrders(db, tripId);
      if (selections.size !== entries.length || entries.some(({ link, due }) =>
        selections.get(link.trip_order_id)?.due !== due)) {
        throw new Error("The trip changed. Reopen the reconciliation form and review the orders.");
      }
      const expected = entries.reduce((sum, { link, due }) =>
        sum + (selections.get(link.trip_order_id).delivered ? due : 0), 0);
      const variance = remitted - expected;
      if ((variance || entries.some(({ link }) => !selections.get(link.trip_order_id).delivered)) && !notes) {
        throw new Error("Enter a trip note explaining the cash variance or failed delivery.");
      }
      const now = DateTimeUtil.nowISO();

      const entriesByLink = new Map(entries.map(entry => [entry.link.trip_order_id, entry]));
      let remainingRemittance = remitted;
      for (const [linkId, { delivered }] of selections) {
        const { link, order, due } = entriesByLink.get(linkId);
        const collected = delivered ? Math.min(due, remainingRemittance) : 0;
        remainingRemittance -= collected;
        const items = (await db.getAll("Order_Items")).filter(item => item.order_id === order.order_id);
        await db.update("Delivery_Trip_Orders", link.trip_order_id, {
          delivery_result: delivered ? "delivered" : "failed",
          quantities_delivered: delivered ? items.reduce((sum, item) => sum + item.quantity, 0) : 0,
          notes: delivered ? "Cash remittance applied: " + Currency.formatPHP(collected) : notes,
        });
        await db.update("Orders", order.order_id, {
          order_status: delivered ? "completed" : "preparing",
          payment_status: delivered && order.payment_status === "unpaid_pending_cod" && collected >= due ? "paid_cash" : order.payment_status,
        });
        if (collected > 0) {
          await db.insert("Payments", {
            order_id: order.order_id,
            customer_id: order.customer_id,
            transaction_type: "delivery_cod",
            amount: collected,
            cash_tendered: collected,
            change_due: 0,
            received_at: now,
            reference_note: "Cash accepted from delivery trip #" + tripId,
          });
        }
      }

      await db.update("Delivery_Trips", tripId, {
        return_time: now,
        expected_cod: expected,
        actual_remittance: remitted,
        returned_containers: emptiesReturned,
        unreturned_containers: unreturnedContainers,
        damaged_containers: damagedContainers,
        variance,
        trip_status: "reconciled",
        notes: [trip.notes, notes].filter(Boolean).join(" | "),
      });
      // Record excess cash once, separately from amounts applied to orders.
      if (remainingRemittance > 0) {
        await db.insert("Payments", {
          order_id: null,
          customer_id: null,
          transaction_type: "delivery_cod",
          amount: remainingRemittance,
          cash_tendered: remainingRemittance,
          change_due: 0,
          received_at: now,
          reference_note: "Cash accepted from delivery trip #" + tripId,
        });
      }
      if (emptiesReturned > 0) {
        const products = await db.getAll("Products");
        const refill = products.find(product => product.category === "Refill");
        if (!refill) throw new Error("A refill product is required to record returned containers.");
        await db.insert("Inventory_Movements", {
          product_id: refill.product_id,
          movement_type: "empty_return",
          quantity: emptiesReturned,
          related_order_id: null,
          reason: "Empty containers returned from delivery trip #" + tripId,
          created_at: now,
          admin_id: 1,
        });
      }
      await db.logAudit("DELIVERY_RECONCILE", "Delivery_Trips", tripId,
        "Expected " + Currency.formatPHP(expected) + ", accepted " + Currency.formatPHP(remitted) +
        ", variance " + Currency.formatPHP(variance) + (notes ? ". " + notes : ""),
        null, { expected, remitted, variance, emptiesReturned, unreturnedContainers, damagedContainers });
    });

    this.showToast("Trip #" + tripId + " reconciled. Actual remittance recorded.", "success");
    this.closeModal("modal-trip-reconcile");
    await this.renderDeliveryView();
    await this.renderCashView();
    await this.renderDashboard();
    await this.renderOrdersTable();
  }

  // =========================================================================
  // 9. CASH DRAWER & DAILY CLOSING (Z-READING) (FR-CASH)
  // =========================================================================
  async openCashRefundModal() {
    const db = window.wrsmsDB;
    const orders = await db.getAll("Orders");
    const payments = (await db.getAll("Payments")).filter(payment => payment.transaction_type !== "deposit_refund");
    const field = id => document.getElementById(id);
    field("refund-order").replaceChildren(new Option("No order reference", ""),
      ...orders.map(order => new Option(order.order_number, order.order_id)));
    field("refund-payment").replaceChildren(new Option("No payment reference", ""),
      ...payments.map(payment => new Option("#" + payment.payment_id + " · " +
        Currency.formatPHP(payment.amount) + " · " + DateTimeUtil.formatDateTime(payment.received_at), payment.payment_id)));
    field("refund-payment").onchange = () => {
      const selected = payments.find(payment => payment.payment_id === Number(field("refund-payment").value));
      if (selected?.order_id) field("refund-order").value = selected.order_id;
    };
    const history = (await db.getAll("Cash_Refunds")).slice(-10).reverse();
    field("cash-refund-history").replaceChildren(...history.map(refund => {
      const entry = document.createElement("li");
      entry.textContent = [DateTimeUtil.formatDateTime(refund.refunded_at),
        Currency.formatPHP(refund.amount), refund.source_reference, refund.reason].filter(Boolean).join(" · ");
      return entry;
    }));
    field("refund-amount").value = "";
    field("refund-reason").value = "";
    this.openModal("modal-cash-refund");
  }

  async saveCashRefund() {
    const field = id => document.getElementById(id);
    const amountInput = field("refund-amount");
    const amount = Currency.toCentavos(amountInput.value);
    const reason = field("refund-reason").value.trim();
    const paymentId = Number(field("refund-payment").value) || null;
    const selectedOrderId = Number(field("refund-order").value) || null;
    if (!amountInput.checkValidity() || !Number.isSafeInteger(amount) || amount <= 0 || !reason) {
      throw new Error("Enter a positive cash amount and a refund reason.");
    }

    await window.wrsmsDB.transaction(async db => {
      const payment = paymentId ? await db.getById("Payments", paymentId) : null;
      if (paymentId && (!payment || payment.transaction_type === "deposit_refund")) throw new Error("Select an original cash receipt.");
      if (payment?.order_id && selectedOrderId && payment.order_id !== selectedOrderId) {
        throw new Error("The selected payment belongs to a different order.");
      }
      const orderId = payment?.order_id || selectedOrderId;
      const order = orderId ? await db.getById("Orders", orderId) : null;
      if (orderId && !order) throw new Error("The original order is no longer available.");
      const history = await db.getAll("Cash_Refunds");
      if (payment && history.filter(refund => refund.payment_id === paymentId)
          .reduce((total, refund) => total + refund.amount, amount) > payment.amount) {
        throw new Error("The refund exceeds the amount still refundable on this payment.");
      }
      const refund = await db.insert("Cash_Refunds", {
        order_id: orderId,
        payment_id: paymentId,
        source_reference: [order?.order_number, paymentId && "Payment #" + paymentId].filter(Boolean).join(" / "),
        amount,
        reason,
        refunded_at: DateTimeUtil.nowISO(),
      });
      await db.logAudit("CASH_REFUND", "Cash_Refunds", refund.refund_id, reason, null, refund);
    });

    this.closeModal("modal-cash-refund");
    this.showToast("Cash refund recorded.", "success");
    await this.renderCashView();
  }

  async getCashClosingActivity(businessDate) {
    const db = window.wrsmsDB;
    const [orders, payments, refunds, orderItems] = await Promise.all([
      db.getAll("Orders"), db.getAll("Payments"), db.getAll("Cash_Refunds"),
      db.getAll("Order_Items"),
    ]);
    const cancelledOrders = new Set(orders
      .filter(order => ["cancelled", "voided"].includes(order.order_status))
      .map(order => Number(order.order_id)));
    const dayRefunds = refunds.filter(refund => DateTimeUtil.toDateOnlyStr(refund.refunded_at) === businessDate);
    const refundedPayments = new Set(dayRefunds.filter(refund => refund.payment_id).map(refund => Number(refund.payment_id)));
    const refundedOrders = new Set(dayRefunds.filter(refund => !refund.payment_id && refund.order_id)
      .map(refund => Number(refund.order_id)));
    const depositsByOrder = new Map();
    for (const item of orderItems) {
      if (item.deposit_amount > 0) {
        depositsByOrder.set(item.order_id, (depositsByOrder.get(item.order_id) || 0) + item.deposit_amount);
      }
    }
    for (const payment of payments) {
      if (payment.transaction_type === "container_deposit") depositsByOrder.delete(payment.order_id);
    }

    // Keep both sides of a same-day physical refund in the drawer calculation.
    return {
      payments: payments.filter(payment => payment.received_at &&
        DateTimeUtil.toDateOnlyStr(payment.received_at) === businessDate &&
        !(payment.transaction_type === "cash_sale" && cancelledOrders.has(Number(payment.order_id)) &&
          !refundedPayments.has(Number(payment.payment_id)) && !refundedOrders.has(Number(payment.order_id))))
        .flatMap(payment => {
          if (payment.transaction_type !== "cash_sale") return [payment];
          const embeddedDeposit = Math.min(payment.amount, depositsByOrder.get(payment.order_id) || 0);
          if (!embeddedDeposit) return [payment];
          depositsByOrder.set(payment.order_id, depositsByOrder.get(payment.order_id) - embeddedDeposit);
          return [{ ...payment, amount: payment.amount - embeddedDeposit },
            { ...payment, transaction_type: "container_deposit", amount: embeddedDeposit }];
        }),
      refunds: dayRefunds,
    };
  }

  async renderCashView() {
    const todayStr = DateTimeUtil.todayDateStr();
    const { payments: todayPayments, refunds } = await this.getCashClosingActivity(todayStr);
    const expenses = await window.wrsmsDB.getAll("Expenses");
    const closings = await window.wrsmsDB.getAll("Cash_Closings");

    let counterCash = 0;
    let riderCod = 0;
    let deposits = 0;
    let accountCollections = 0;

    for (const p of todayPayments) {
      if (p.transaction_type === "cash_sale")
        counterCash += Number(p.amount) || 0;
      else if (p.transaction_type === "delivery_cod")
        riderCod += Number(p.amount) || 0;
      else if (p.transaction_type === "account_collection")
        accountCollections += p.amount;
      else if (p.transaction_type === "container_deposit")
        deposits += Number(p.amount) || 0;
    }

    const refundTotal = refunds
      .reduce((total, refund) => total + refund.amount, 0) +
      todayPayments.filter(payment => payment.transaction_type === "deposit_refund")
        .reduce((total, payment) => total + payment.amount, 0);
    document.getElementById("cash-reg-refunds").textContent = Currency.formatPHP(refundTotal);

    // Drawer Expenses for today
    const todayExpenses = expenses.filter((e) => {
      const isToday =
        e.expense_date &&
        DateTimeUtil.toDateOnlyStr(e.expense_date) === todayStr;
      const isDrawer = Boolean(
        Number(e.paid_from_drawer) ||
        e.paid_from_drawer === true ||
        e.paid_from_drawer === "true",
      );
      return isToday && isDrawer;
    });

    let drawerExp = 0;
    for (const e of todayExpenses) {
      drawerExp += Number(e.amount) || 0;
    }

    document.getElementById("cash-reg-receipts").textContent =
      Currency.formatPHP(counterCash);
    document.getElementById("cash-reg-cod").textContent =
      Currency.formatPHP(riderCod);
    document.getElementById("cash-reg-collections").textContent =
      Currency.formatPHP(accountCollections);
    document.getElementById("cash-reg-deposits").textContent =
      Currency.formatPHP(deposits);
    document.getElementById("cash-reg-expenses").textContent =
      Currency.formatPHP(drawerExp);

    // Expenses Table with CRUD Actions
    const expTbody = document.getElementById("expenses-table-body");
    expTbody.innerHTML =
      [...expenses]
        .reverse()
        .map((e) => {
          const isDrawer = Boolean(
            Number(e.paid_from_drawer) ||
            e.paid_from_drawer === true ||
            e.paid_from_drawer === "true",
          );
          return `
        <tr>
          <td>${DateTimeUtil.formatDate(e.expense_date)}</td>
          <td><span class="badge badge-neutral">${e.category}</span></td>
          <td>${e.description}</td>
          <td>${isDrawer ? '<span class="badge badge-warning">Drawer Paid</span>' : '<span class="badge badge-neutral">Other</span>'}</td>
          <td><strong style="color: #dc2626;">-${Currency.formatPHP(e.amount)}</strong></td>
          <td>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.editExpenseModal(${e.expense_id})">Edit</button>
              <button class="btn btn-danger btn-sm" onclick="window.wrsmsApp.deleteExpense(${e.expense_id})">Delete</button>
            </div>
          </td>
        </tr>
      `;
        })
        .join("") ||
      '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No expenses recorded.</td></tr>';

    // Closings Archive with CRUD Actions
    const closingsTbody = document.getElementById("closings-table-body");
    closingsTbody.innerHTML =
      [...closings]
        .reverse()
        .map(
          (c) => `
      <tr>
        <td><strong>${DateTimeUtil.formatDate(c.business_date)}</strong></td>
        <td>${Currency.formatPHP(c.opening_float)}</td>
        <td>${Currency.formatPHP(c.cash_receipts + c.accepted_rider_remittance + c.account_collections + c.deposits)}</td>
        <td>${Currency.formatPHP(c.drawer_expenses + (c.cash_refunds || 0))}</td>
        <td><strong>${Currency.formatPHP(c.expected_cash)}</strong></td>
        <td><strong>${Currency.formatPHP(c.actual_cash)}</strong></td>
        <td>
          <span class="badge ${c.variance === 0 ? "badge-success" : c.variance > 0 ? "badge-info" : "badge-danger"}">
            ${c.variance === 0 ? "Exact" : c.variance > 0 ? `+${Currency.formatPHP(c.variance)} (Over)` : `${Currency.formatPHP(c.variance)} (Short)`}
          </span>
        </td>
        <td>${DateTimeUtil.formatDateTime(c.closed_at)}</td>
        <td>
          <div style="display: flex; gap: 6px;">
            <button class="btn btn-secondary btn-sm" onclick="window.wrsmsApp.printZReading(${c.closing_id})">Print Z-Slip</button>
            <button class="btn btn-primary btn-sm" onclick="window.wrsmsApp.editClosingModal(${c.closing_id})">Correct</button>
          </div>
        </td>
      </tr>
    `,
        )
        .join("") ||
      '<tr><td colspan="9" style="text-align: center; color: var(--text-muted);">No daily closings recorded yet.</td></tr>';
  }

  // Operating Expense CRUD (FR-CASH-05)
  openExpenseModal() {
    document.getElementById("exp-id").value = "";
    document.getElementById("exp-date").value = DateTimeUtil.todayDateStr();
    document.getElementById("exp-category").value = "Supplies";
    document.getElementById("exp-amount").value = "";
    document.getElementById("exp-desc").value = "";
    document.getElementById("exp-drawer").checked = true;
    document.getElementById("modal-expense-title").textContent =
      "Record Station Expense ";
    document.getElementById("btn-submit-expense").textContent =
      "Save Expense Record";
    this.openModal("modal-expense");
  }

  async editExpenseModal(expenseId) {
    const expense = await window.wrsmsDB.getById("Expenses", expenseId);
    if (!expense) return;

    document.getElementById("exp-id").value = expense.expense_id;
    document.getElementById("exp-date").value =
      DateTimeUtil.toDateOnlyStr(expense.expense_date) ||
      DateTimeUtil.todayDateStr();
    document.getElementById("exp-category").value = expense.category;
    document.getElementById("exp-amount").value = Currency.toPesos(
      expense.amount,
    ).toFixed(2);
    document.getElementById("exp-desc").value = expense.description || "";
    document.getElementById("exp-drawer").checked = Boolean(
      Number(expense.paid_from_drawer) ||
      expense.paid_from_drawer === true ||
      expense.paid_from_drawer === "true",
    );
    document.getElementById("modal-expense-title").textContent =
      "Edit Station Expense ";
    document.getElementById("btn-submit-expense").textContent =
      "Update Expense Record";
    this.openModal("modal-expense");
  }

  async saveExpense() {
    const expId = document.getElementById("exp-id").value;
    const category = document.getElementById("exp-category").value;
    const amountPesos = Number(document.getElementById("exp-amount").value);
    const desc = document.getElementById("exp-desc").value.trim();
    const expDate =
      document.getElementById("exp-date").value || DateTimeUtil.todayDateStr();
    const paidFromDrawer = document.getElementById("exp-drawer").checked
      ? 1
      : 0;

    if (isNaN(amountPesos) || amountPesos <= 0 || !desc) {
      this.showToast(
        "Please enter a valid expense description and positive amount.",
        "danger",
      );
      return;
    }

    const amountCentavos = Currency.toCentavos(amountPesos);

    if (expId) {
      await window.wrsmsDB.update("Expenses", Number(expId), {
        category,
        amount: amountCentavos,
        description: desc,
        expense_date: expDate,
        paid_from_drawer: paidFromDrawer,
      });

      await window.wrsmsDB.logAudit(
        "EXPENSE_UPDATED",
        "Expenses",
        category,
        `Station expense updated: ${Currency.formatPHP(amountCentavos)} (${desc})`,
      );

      this.showToast("Operating expense updated.", "success");
    } else {
      await window.wrsmsDB.insert("Expenses", {
        category,
        amount: amountCentavos,
        description: desc,
        expense_date: expDate,
        paid_from_drawer: paidFromDrawer,
        admin_id: 1,
      });

      await window.wrsmsDB.logAudit(
        "EXPENSE_RECORD",
        "Expenses",
        category,
        `Station expense recorded: ${Currency.formatPHP(amountCentavos)} (${desc})`,
      );

      this.showToast("Operating expense recorded.", "success");
    }

    this.closeModal("modal-expense");
    await this.renderCashView();
  }

  deleteExpense(expenseId) {
    this.openConfirmation(
      "Delete Operating Expense",
      "Are you sure you want to delete this expense record? This will adjust drawer cash calculations.",
      true,
      async (reason) => {
        const exp = await window.wrsmsDB.getById("Expenses", expenseId);
        await window.wrsmsDB.delete("Expenses", expenseId);
        await window.wrsmsDB.logAudit(
          "EXPENSE_DELETED",
          "Expenses",
          exp ? exp.category : String(expenseId),
          `Operating expense deleted: ${exp ? Currency.formatPHP(exp.amount) : ""}. Reason: ${reason || "Admin deletion"}`,
        );
        this.showToast("Operating expense deleted.", "info");
        await this.renderCashView();
      },
    );
  }

  // Daily Closing / Z-Reading CRUD (FR-CASH-06, FR-CASH-07, FR-CASH-08)
  async openClosingModal() {
    const todayStr = DateTimeUtil.todayDateStr();
    document.getElementById("close-id").value = "";
    document.getElementById("close-date").value = todayStr;
    document.getElementById("close-float").value = "1000.00";
    document.getElementById("close-actual").value = "";
    document.getElementById("modal-closing-title").textContent =
      "Perform Daily Cash Closing / Z-Reading";
    document.getElementById("btn-submit-daily-closing").textContent =
      "Finalize & Save Daily Closing";

    await this.recalcClosingModalValues();

    const floatInput = document.getElementById("close-float");
    const actualInput = document.getElementById("close-actual");
    const dateInput = document.getElementById("close-date");

    floatInput.oninput = () => this.recalcClosingModalValues();
    actualInput.oninput = () => this.recalcClosingModalValues();
    dateInput.onchange = () => this.recalcClosingModalValues();
    dateInput.oninput = () => this.recalcClosingModalValues();

    this.openModal("modal-closing");
  }

  async editClosingModal(closingId) {
    const closing = await window.wrsmsDB.getById("Cash_Closings", closingId);
    if (!closing) return;

    document.getElementById("close-id").value = closing.closing_id;
    document.getElementById("close-date").value = closing.business_date;
    document.getElementById("close-float").value = Currency.toPesos(
      closing.opening_float,
    ).toFixed(2);
    document.getElementById("close-actual").value = Currency.toPesos(
      closing.actual_cash,
    ).toFixed(2);
    document.getElementById("modal-closing-title").textContent =
      "Edit Daily Cash Closing / Z-Reading";
    document.getElementById("btn-submit-daily-closing").textContent =
      "Update Daily Closing";

    await this.recalcClosingModalValues();

    const floatInput = document.getElementById("close-float");
    const actualInput = document.getElementById("close-actual");
    const dateInput = document.getElementById("close-date");

    floatInput.oninput = () => this.recalcClosingModalValues();
    actualInput.oninput = () => this.recalcClosingModalValues();
    dateInput.onchange = () => this.recalcClosingModalValues();
    dateInput.oninput = () => this.recalcClosingModalValues();

    this.openModal("modal-closing");
  }

  async recalcClosingModalValues() {
    const businessDate =
      document.getElementById("close-date").value ||
      DateTimeUtil.todayDateStr();
    const floatPesos =
      Number(document.getElementById("close-float").value) || 0;
    const floatCentavos = Currency.toCentavos(floatPesos);

    const { payments: dayPayments, refunds: recordedRefunds } = await this.getCashClosingActivity(businessDate);
    const expenses = await window.wrsmsDB.getAll("Expenses");
    let counterCash = 0;
    let riderRemit = 0;
    let deposits = 0;
    let accountCollections = 0;
    let refunds = recordedRefunds
      .reduce((total, refund) => total + refund.amount, 0);

    for (const p of dayPayments) {
      if (p.transaction_type === "cash_sale")
        counterCash += Number(p.amount) || 0;
      else if (p.transaction_type === "delivery_cod")
        riderRemit += Number(p.amount) || 0;
      else if (p.transaction_type === "account_collection")
        accountCollections += p.amount;
      else if (p.transaction_type === "container_deposit")
        deposits += Number(p.amount) || 0;
      else if (p.transaction_type === "deposit_refund")
        refunds += Number(p.amount) || 0;
    }

    // Get all expenses recorded for the selected business date
    const dayExpensesAll = expenses.filter(
      (e) =>
        e.expense_date &&
        DateTimeUtil.toDateOnlyStr(e.expense_date) === businessDate,
    );
    let drawerExp = 0;
    for (const e of dayExpensesAll) {
      const isDrawer = Boolean(
        Number(e.paid_from_drawer) ||
        e.paid_from_drawer === true ||
        e.paid_from_drawer === "true",
      );
      if (isDrawer) {
        drawerExp += Number(e.amount) || 0;
      }
    }

    // Render detailed expense breakdown in modal to make expense connectivity 100% visible
    const countBadge = document.getElementById("close-expenses-count-badge");
    const breakdownList = document.getElementById(
      "close-expenses-breakdown-list",
    );
    if (countBadge && breakdownList) {
      countBadge.textContent = `${dayExpensesAll.length} item(s)`;
      if (dayExpensesAll.length === 0) {
        breakdownList.innerHTML = `<div style="color: var(--text-muted); padding: 6px 0; text-align: center;">No operating expenses recorded for this business date.</div>`;
      } else {
        breakdownList.innerHTML = dayExpensesAll
          .map((e) => {
            const isDrawer = Boolean(
              Number(e.paid_from_drawer) ||
              e.paid_from_drawer === true ||
              e.paid_from_drawer === "true",
            );
            return `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--border-color);">
              <div>
                <strong>${e.category}</strong>: ${e.description}
                <span class="badge ${isDrawer ? "badge-warning" : "badge-neutral"}" style="font-size: 10.5px; margin-left: 6px;">
                  ${isDrawer ? "Deducted from Drawer" : "Non-Drawer"}
                </span>
              </div>
              <strong style="color: ${isDrawer ? "#dc2626" : "var(--text-main)"};">-${Currency.formatPHP(e.amount)}</strong>
            </div>
          `;
          })
          .join("");
      }
    }

    // Formula (FR-CASH-06)
    const expectedCashCentavos =
      floatCentavos +
      counterCash +
      riderRemit +
      accountCollections +
      deposits -
      refunds -
      drawerExp;

    document.getElementById("close-disp-receipts").textContent =
      Currency.formatPHP(counterCash);
    document.getElementById("close-disp-cod").textContent =
      Currency.formatPHP(riderRemit);
    document.getElementById("close-disp-colls").textContent =
      Currency.formatPHP(accountCollections);
    document.getElementById("close-disp-deposits").textContent =
      Currency.formatPHP(deposits);
    document.getElementById("close-disp-refunds").textContent =
      Currency.formatPHP(refunds);
    document.getElementById("close-disp-expenses").textContent =
      Currency.formatPHP(drawerExp);
    document.getElementById("close-disp-expected").textContent =
      Currency.formatPHP(expectedCashCentavos);

    const actualPesos =
      Number(document.getElementById("close-actual").value) || 0;
    const actualCentavos = Currency.toCentavos(actualPesos);
    const variance = actualCentavos - expectedCashCentavos;

    const varEl = document.getElementById("close-variance");
    if (variance === 0) {
      varEl.value = "₱0.00 (Exact Balance)";
      varEl.style.color = "var(--success)";
    } else if (variance > 0) {
      varEl.value = `+${Currency.formatPHP(variance)} (Cash Over)`;
      varEl.style.color = "var(--info)";
    } else {
      varEl.value = `${Currency.formatPHP(variance)} (Cash Short)`;
      varEl.style.color = "var(--danger)";
    }

    return {
      opening_float: floatCentavos,
      cash_receipts: counterCash,
      accepted_rider_remittance: riderRemit,
      account_collections: accountCollections,
      deposits,
      cash_refunds: refunds,
      drawer_expenses: drawerExp,
      expected_cash: expectedCashCentavos,
      actual_cash: actualCentavos,
      variance,
    };
  }

  async finalizeDailyClosing() {
    const calc = await this.recalcClosingModalValues();
    const businessDate = document.getElementById("close-date").value;
    const closeId = document.getElementById("close-id").value;

    const db = window.wrsmsDB;
    const current = (await db.getAll("Cash_Closings")).find(row =>
      closeId ? row.closing_id === Number(closeId) : row.business_date === businessDate);
    if (!businessDate || (current && current.business_date !== businessDate)) throw new Error("Select the original business date.");
    const reason = current ? window.prompt("Enter a reason to correct this finalized Z-reading.")?.trim() : "";
    if (current && !reason) return;
    const record = await db.transaction(async station => {
      const previous = (await station.getAll("Cash_Closings")).find(row => row.business_date === businessDate);
      if (JSON.stringify(previous) !== JSON.stringify(current)) throw new Error("The closing changed. Reopen the form.");
      const values = { ...calc, business_date: businessDate, closed_at: DateTimeUtil.nowISO() };
      const saved = current ? await station.update("Cash_Closings", current.closing_id, values) :
        await station.insert("Cash_Closings", values);
      await station.logAudit(current ? "CLOSING_UPDATED" : "CLOSING_FINALIZED", "Cash_Closings", businessDate,
        reason || "Administrator finalized daily cash closing.", previous, saved);
      return saved;
    });
    this.showToast("Daily closing saved successfully.", "success");
    this.closeModal("modal-closing");
    await this.renderCashView();
    this.printZReading(record.closing_id);
  }

  async printZReading(closingId) {
    const closing = await window.wrsmsDB.getById("Cash_Closings", closingId);
    if (!closing) return;

    const container = document.getElementById("z-slip-print-container");
    if (!container) return;

    container.innerHTML = `
      <div class="receipt-paper" style="max-width: 420px; font-size: 13px;">
        <div class="receipt-center">
          <h2 style="font-size: 17px; font-weight: bold;">AQUA PURE WATER REFILLING</h2>
          <p style="font-size: 13px; font-weight: bold; margin: 4px 0;">DAILY CASH CLOSING / Z-READING</p>
          <p style="font-size: 11px;">Business Date: ${DateTimeUtil.formatDate(closing.business_date)}</p>
          <p style="font-size: 11px;">Closed At: ${DateTimeUtil.formatDateTime(closing.closed_at)}</p>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-row">
          <span>Opening Cash Float:</span>
          <strong>${Currency.formatPHP(closing.opening_float)}</strong>
        </div>
        <div class="receipt-divider"></div>
        <div style="font-weight: bold; margin-bottom: 4px;">PHYSICAL CASH INFLOWS:</div>
        <div class="receipt-row">
          <span>(+) Counter Cash Sales:</span>
          <span>${Currency.formatPHP(closing.cash_receipts)}</span>
        </div>
        <div class="receipt-row">
          <span>(+) Accepted Rider Remittance:</span>
          <span>${Currency.formatPHP(closing.accepted_rider_remittance)}</span>
        </div>
        <div class="receipt-row">
          <span>(+) Account Collections (Ledger Paid):</span>
          <span>${Currency.formatPHP(closing.account_collections)}</span>
        </div>
        <div class="receipt-row">
          <span>(+) Container Deposits:</span>
          <span>${Currency.formatPHP(closing.deposits)}</span>
        </div>
        <div class="receipt-divider"></div>
        <div style="font-weight: bold; margin-bottom: 4px;">CASH OUTFLOWS:</div>
        <div class="receipt-row" style="color: #dc2626;">
          <span>(-) Cash Refunds:</span>
          <span>${Currency.formatPHP(closing.cash_refunds || 0)}</span>
        </div>
        <div class="receipt-row" style="color: #dc2626;">
          <span>(-) Drawer Expenses:</span>
          <span>${Currency.formatPHP(closing.drawer_expenses)}</span>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-row" style="font-size: 14px; font-weight: bold;">
          <span>EXPECTED CASH:</span>
          <span>${Currency.formatPHP(closing.expected_cash)}</span>
        </div>
        <div class="receipt-row" style="font-size: 14px; font-weight: bold;">
          <span>ACTUAL COUNTED CASH:</span>
          <span>${Currency.formatPHP(closing.actual_cash)}</span>
        </div>
        <div class="receipt-row" style="font-size: 14px; font-weight: bold; margin-top: 4px;">
          <span>CASH VARIANCE:</span>
          <span style="color: ${closing.variance === 0 ? "var(--success)" : closing.variance > 0 ? "var(--info)" : "var(--danger)"};">
            ${closing.variance === 0 ? "EXACT (₱0.00)" : closing.variance > 0 ? `+${Currency.formatPHP(closing.variance)} (OVER)` : `${Currency.formatPHP(closing.variance)} (SHORT)`}
          </span>
        </div>
        <div class="receipt-divider"></div>
        <div style="font-size: 11px; margin-top: 15px;">
          <p>Station Administrator: _____________________</p>
          <p style="margin-top: 8px;">Station Owner Verified: _____________________</p>
        </div>
      </div>
    `;

    this.openModal("modal-z-slip");
  }

  // =========================================================================
  // 10. OPERATIONAL & FINANCIAL REPORTS (FR-REP)
  // =========================================================================
  async initReportsView() {
    const today = DateTimeUtil.todayDateStr();
    document.getElementById("report-start-date").value = today;
    document.getElementById("report-end-date").value = today;
    await this.generateReport();
  }

  async generateReport() {
    const reportType = document.getElementById("report-type-select").value;
    const startDate = document.getElementById("report-start-date").value;
    const endDate = document.getElementById("report-end-date").value;

    const target = document.getElementById("report-render-target");
    target.innerHTML = `<div style="text-align: center; padding: 30px;">Generating ${reportType} report...</div>`;

    if (startDate && endDate && startDate > endDate) {
      target.textContent = "The start date must be on or before the end date.";
      return;
    }
    if (reportType === "receivables") {
      await this.generateAccountReport(target, startDate, endDate);
    } else if (reportType === "sales_summary") {
      await this.generateSalesSummaryReport(startDate, endDate);
    } else if (reportType === "product_sales") {
      await this.generateProductSalesReport(startDate, endDate);
    } else if (reportType === "container_ledger") {
      await this.generateContainerLedgerReport();
    } else if (reportType === "delivery_cod") {
      await this.generateDeliveryCodReport(startDate, endDate);
    } else if (reportType === "expenses_report") {
      await this.generateExpensesReport(startDate, endDate);
    } else if (reportType === "cash_closing") {
      await this.generateCashClosingReport(startDate, endDate);
    } else if (reportType === "order_status" || reportType === "stock_movements") {
      const inventory = reportType === "stock_movements";
      const records = await window.wrsmsDB.getAll(inventory ? "Inventory_Movements" : "Orders");
      const products = inventory ? await window.wrsmsDB.getAll("Products") : [];
      const productNames = new Map(products.map(product => [product.product_id, product.name]));
      const columns = inventory
        ? ["Date", "Product", "Movement", "Previous", "Quantity", "New", "Order ID", "Admin ID", "Reason"]
        : ["Date", "Order", "Type", "Order Status", "Payment Status", "Total"];
      const rows = records.filter(record => {
        const date = DateTimeUtil.toDateOnlyStr(record.created_at);
        return (!startDate || date >= startDate) && (!endDate || date <= endDate);
      }).reverse();
      const title = inventory ? "Inventory Stock Movements" : "Order Status";
      target.innerHTML = `<h2>${title}</h2><table class="data-table"><thead></thead><tbody></tbody></table>`;
      const table = target.querySelector("table");
      const header = table.tHead.insertRow();
      for (const column of columns) {
        const cell = document.createElement("th");
        cell.textContent = column;
        header.appendChild(cell);
      }
      for (const record of rows) {
        const values = inventory
          ? [record.created_at, productNames.get(record.product_id), record.movement_type, record.previous_qty,
              record.adjusted_qty ?? record.quantity, record.new_qty, record.related_order_id, record.admin_id, record.reason]
          : [record.created_at, record.order_number, record.order_type, record.order_status, record.payment_status,
              Currency.formatPHP(record.total_amount)];
        const row = table.tBodies[0].insertRow();
        for (const value of values) row.insertCell().textContent = value ?? "—";
      }
    }
  }

  async generateAccountReport(target, startDate, endDate) {
    const db = window.wrsmsDB;
    const [customers, orders, ledger] = await Promise.all([
      db.getAll("Customers"), db.getAll("Orders"), db.getAll("Customer_Account_Ledger"),
    ]);
    const orderNumbers = new Map(orders.map(order => [order.order_id, order.order_number]));
    target.innerHTML = "<h2>Customer Receivables and Statements</h2><label>Customer <select></select></label><p></p><table class=\"data-table\"><thead></thead><tbody></tbody></table>";
    target.querySelector("p").textContent = [startDate || "Beginning", endDate || "Present"].join(" to ") + " · Generated " + DateTimeUtil.todayDateStr();
    const selector = target.querySelector("select");
    selector.add(new Option("All customers", ""));
    for (const customer of customers) selector.add(new Option(customer.full_name, customer.customer_id));
    const names = new Map(customers.map(customer => [customer.customer_id, customer.full_name]));
    const table = target.querySelector("table");
    const header = table.tHead.insertRow();
    for (const title of ["Customer", "Date", "Order", "Entry", "Charge", "Credit", "Balance", "Notes"]) {
      const cell = document.createElement("th");
      cell.textContent = title;
      header.appendChild(cell);
    }
    const render = () => {
      const body = table.tBodies[0];
      body.replaceChildren();
      const balances = new Map();
      for (const entry of [...ledger].sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.entry_id - b.entry_id)) {
        if (selector.value && entry.customer_id !== Number(selector.value)) continue;
        const date = DateTimeUtil.toDateOnlyStr(entry.entry_date);
        if (endDate && date > endDate) continue;
        const balance = (balances.get(entry.customer_id) ?? 0) + entry.debit_amount - entry.credit_amount;
        balances.set(entry.customer_id, balance);
        if (startDate && date < startDate) continue;
        const row = body.insertRow();
        for (const value of [names.get(entry.customer_id), date, orderNumbers.get(entry.order_id), entry.entry_type,
          Currency.formatPHP(entry.debit_amount), Currency.formatPHP(entry.credit_amount), Currency.formatPHP(balance), entry.notes]) {
          row.insertCell().textContent = value ?? "—";
        }
      }
      for (const [customerId, balance] of balances) {
        const row = body.insertRow();
        for (const value of [names.get(customerId), endDate || "Current", "", "Outstanding", "", "", Currency.formatPHP(balance), ""]) {
          row.insertCell().textContent = value ?? "—";
        }
      }
    };
    selector.addEventListener("change", render);
    render();
  }

  async generateCashClosingReport(startDate, endDate) {
    const closings = await window.wrsmsDB.getAll("Cash_Closings");
    const rows = closings.filter(row =>
      (!startDate || row.business_date >= startDate) && (!endDate || row.business_date <= endDate))
      .map(row => `<tr><td>${row.business_date}</td><td>${Currency.formatPHP(row.expected_cash)}</td>
        <td>${Currency.formatPHP(row.actual_cash)}</td><td>${Currency.formatPHP(row.variance)}</td></tr>`);
    document.getElementById("report-render-target").innerHTML = `
      <h2>Daily Cash Closing</h2>
      <table class="data-table">
        <thead><tr><th>Business Date</th><th>Expected Cash</th><th>Counted Cash</th><th>Variance</th></tr></thead>
        <tbody>${rows.join("") || '<tr><td colspan="4">No saved cash closings for this period.</td></tr>'}</tbody>
      </table>`;
  }

  async generateSalesSummaryReport(startDate, endDate) {
    const orders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const payments = await window.wrsmsDB.getAll("Payments");


    const activeCustomerIds = new Set(customers.map((c) => c.customer_id));

    const cancelledOrderIds = new Set(
      orders
        .filter((o) => ["cancelled", "voided"].includes(o.order_status))
        .map((o) => o.order_id),
    );

    // Filter valid orders whose customer exists if customer_id is set
    const validOrders = orders.filter((o) => {
      if (o.customer_id && !activeCustomerIds.has(o.customer_id)) return false;
      return true;
    });
    const validOrderIds = new Set(validOrders.map((o) => o.order_id));

    const filteredOrders = validOrders.filter((o) => {
      const d = DateTimeUtil.toDateOnlyStr(o.created_at);
      return (!startDate || d >= startDate) && (!endDate || d <= endDate);
    });

    // Exclude payments belonging to cancelled orders, deleted customers, deleted orders, or voided ledger collections
    const periodPayments = payments.filter((p) => {
      const d = p.received_at ? DateTimeUtil.toDateOnlyStr(p.received_at) : "";
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      if (p.order_id && (!validOrderIds.has(p.order_id) || cancelledOrderIds.has(p.order_id))) {
        return false;
      }
      if (p.customer_id && !activeCustomerIds.has(p.customer_id)) {
        return false;
      }
      if (p.transaction_type === "account_collection") return false;
      return true;
    });

    const depositsByOrder = await this.depositTotalsByOrder();
    let totalCompleted = 0;
    let countWalkIn = 0;
    let countDelivery = 0;

    for (const o of filteredOrders) {
      if (o.order_status === "completed") {
        totalCompleted += o.total_amount - (depositsByOrder.get(o.order_id) ?? 0);
        if (o.order_type === "Walk-In") countWalkIn++;
        else countDelivery++;
      }
    }

    // Cash Inflows Breakdown from Payments (excluding cancelled orders)
    let counterCashSales = 0;
    let deliveryCodSales = 0;

    for (const p of periodPayments) {
      if (p.transaction_type === "cash_sale")
        counterCashSales += Number(p.amount) || 0;
      else if (p.transaction_type === "delivery_cod")
        deliveryCodSales += Number(p.amount) || 0;
    }


    // Build orders rows in reverse chronological order
    const displayOrders = [...filteredOrders].reverse();
    let rows = "";
    for (const o of displayOrders) {
      let cName = "Walk-In Guest";
      if (o.customer_id) {
        const c = customers.find((x) => x.customer_id === o.customer_id);
        if (c) cName = c.full_name;
      }

      const badgeClass =
        o.order_status === "completed"
          ? "badge-success"
          : ["cancelled", "voided"].includes(o.order_status)
            ? "badge-danger"
            : o.order_status === "preparing"
              ? "badge-warning"
              : "badge-info";

      rows += `
        <tr>
          <td><strong>${o.order_number}</strong></td>
          <td>${DateTimeUtil.formatDateTime(o.created_at)}</td>
          <td><span class="badge badge-neutral">${o.order_type}</span></td>
          <td>${cName}</td>
          <td><span class="badge ${o.payment_status === "paid_cash" ? "badge-success" : o.payment_status === "cancelled" ? "badge-danger" : o.payment_status === "unpaid_pending_cod" ? "badge-neutral" : "badge-warning"}">${o.payment_status}</span></td>
          <td><strong>${Currency.formatPHP(o.total_amount)}</strong></td>
          <td><span class="badge ${badgeClass}">${o.order_status}</span></td>
        </tr>
      `;
    }

    document.getElementById("report-render-target").innerHTML = `
      <div style="background: white; padding: 20px;">
        <div style="border-bottom: 2px solid var(--border-color); padding-bottom: 12px; margin-bottom: 16px;">
          <h2 style="font-size: 18px; color: var(--primary-dark);">Sales Summary Report (FR-REP-01)</h2>
          <p style="font-size: 13px; color: var(--text-muted);">Period: ${startDate || "Start"} to ${endDate || "Present"} &bull; Generated: ${DateTimeUtil.formatDateTime(new Date())}</p>
        </div>

        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px;">
          <div style="background: #f8fafc; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color);">
            <div style="font-size: 12px; color: var(--text-muted);">Total Completed Sales</div>
            <strong style="font-size: 18px; color: var(--success);">${Currency.formatPHP(totalCompleted)}</strong>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Gross completed sales</div>
          </div>

          <div style="background: #f8fafc; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color);">
            <div style="font-size: 12px; color: var(--text-muted);">Physical Cash Collected</div>
            <strong style="font-size: 18px; color: var(--primary);">${Currency.formatPHP(counterCashSales + deliveryCodSales)}</strong>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Counter: ${Currency.formatPHP(counterCashSales)} &bull; COD: ${Currency.formatPHP(deliveryCodSales)}</div>
          </div>

          <div style="background: #f8fafc; padding: 12px; border-radius: var(--radius-sm); border: 1px solid var(--border-color);">
            <div style="font-size: 12px; color: var(--text-muted);">Walk-In vs Delivery</div>
            <strong style="font-size: 18px;">${countWalkIn} / ${countDelivery}</strong>
            <div style="font-size: 11px; color: var(--text-muted); margin-top: 2px;">Orders dispatched/served</div>
          </div>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>Order #</th>
              <th>Date / Time</th>
              <th>Type</th>
              <th>Customer</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="7" style="text-align: center;">No orders in this period.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  }

  async generateProductSalesReport(startDate, endDate) {
    const orderItems = await window.wrsmsDB.getAll("Order_Items");
    const orders = await window.wrsmsDB.getAll("Orders");
    const products = await window.wrsmsDB.getAll("Products");

    const completedOrderIds = new Set(
      orders
        .filter((o) => {
          const d = DateTimeUtil.toDateOnlyStr(o.created_at);
          return (
            o.order_status === "completed" &&
            (!startDate || d >= startDate) &&
            (!endDate || d <= endDate)
          );
        })
        .map((o) => o.order_id),
    );

    const stats = {};
    for (const oi of orderItems) {
      if (completedOrderIds.has(oi.order_id)) {
        if (!stats[oi.product_id]) {
          stats[oi.product_id] = { qty: 0, revenue: 0 };
        }
        stats[oi.product_id].qty += Number(oi.quantity) || 0;
        stats[oi.product_id].revenue += Number(oi.line_total) || 0;
      }
    }

    let rows = "";
    for (const p of products) {
      const s = stats[p.product_id] || { qty: 0, revenue: 0 };
      rows += `
        <tr>
          <td><strong>${p.name}</strong></td>
          <td>${p.category}</td>
          <td>${p.unit}</td>
          <td>${Currency.formatPHP(p.unit_price)}</td>
          <td><strong>${s.qty}</strong></td>
          <td><strong>${Currency.formatPHP(s.revenue)}</strong></td>
        </tr>
      `;
    }

    document.getElementById("report-render-target").innerHTML = `
      <div style="background: white; padding: 20px;">
        <h2 style="font-size: 18px; color: var(--primary-dark); margin-bottom: 6px;">Product Sales Performance (FR-REP-02)</h2>
        <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 16px;">Period: ${startDate} to ${endDate}</p>
        <table class="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Category</th>
              <th>Unit</th>
              <th>Active Price</th>
              <th>Units Sold</th>
              <th>Gross Revenue</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
          </tbody>
        </table>
      </div>
    `;
  }

  async generateContainerLedgerReport() {
    const cStats = await window.wrsmsDB.getContainerStats();
    const customers = await window.wrsmsDB.getAll("Customers");

    let rows = "";
    for (const c of customers) {
      const held = await window.wrsmsDB.getCustomerContainerBalance(
        c.customer_id,
      );
      if (held > 0) {
        rows += `
          <tr>
            <td><strong>${c.full_name}</strong></td>
            <td>${c.customer_type}</td>
            <td>${c.phone}</td>
            <td><strong>${held} units</strong></td>
          </tr>
        `;
      }
    }

    // (FR-REP-02)
    document.getElementById("report-render-target").innerHTML = `
      <div style="background: white; padding: 20px;">
        <h2 style="font-size: 18px; color: var(--primary-dark); margin-bottom: 16px;">Container Custody &amp; Balance Report</h2>
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px;">
          <div style="background: #f8fafc; padding: 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm);">
            <div style="font-size: 12px; color: var(--text-muted);">Filled Units (Station)</div>
            <strong style="font-size: 20px; color: var(--success);">${cStats.filledAvailable}</strong>
          </div>
          <div style="background: #f8fafc; padding: 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm);">
            <div style="font-size: 12px; color: var(--text-muted);">Empty Bottles (Station)</div>
            <strong style="font-size: 20px; color: var(--primary);">${cStats.emptyAtStation}</strong>
          </div>
          <div style="background: #f8fafc; padding: 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm);">
            <div style="font-size: 12px; color: var(--text-muted);">Held by Customers</div>
            <strong style="font-size: 20px; color: var(--warning);">${cStats.customerHeld}</strong>
          </div>
          <div style="background: #f8fafc; padding: 12px; border: 1px solid var(--border-color); border-radius: var(--radius-sm);">
            <div style="font-size: 12px; color: var(--text-muted);">Damaged / Retired</div>
            <strong style="font-size: 20px; color: var(--danger);">${cStats.damagedLost}</strong>
          </div>
        </div>
        <h3 style="font-size: 15px; margin-bottom: 8px;">Customer Container Custody Breakdown</h3>
        <table class="data-table">
          <thead>
            <tr>
              <th>Customer Name</th>
              <th>Customer Type</th>
              <th>Contact Phone</th>
              <th>Reusable Containers Held</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="4" style="text-align: center;">No containers currently held by customers.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  }

  async generateDeliveryCodReport(startDate, endDate) {
    const trips = await window.wrsmsDB.getAll("Delivery_Trips");
    const riders = await window.wrsmsDB.getAll("Delivery_Riders");
    const allTripOrders = await window.wrsmsDB.getAll("Delivery_Trip_Orders");
    const allOrders = await window.wrsmsDB.getAll("Orders");
    const customers = await window.wrsmsDB.getAll("Customers");
    const activeCustIds = new Set(customers.map((c) => c.customer_id));

    const filtered = trips.filter((t) => {
      const d = DateTimeUtil.toDateOnlyStr(t.dispatch_time);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      const myOrders = allTripOrders
        .filter((to) => to.trip_id === t.trip_id)
        .map((to) => allOrders.find((o) => o.order_id === to.order_id))
        .filter((o) => {
          if (!o) return false;
          if (["cancelled", "voided"].includes(o.order_status)) return false;
          if (o.customer_id && !activeCustIds.has(o.customer_id)) return false;

          return true;
        });
      return myOrders.length > 0;
    });

    let totalExpected = 0;
    let totalRemitted = 0;

    let rows = filtered
      .map((t) => {
        const rider = riders.find((r) => r.rider_id === t.rider_id);
        totalExpected += Number(t.expected_cod) || 0;
        totalRemitted += Number(t.actual_remittance) || 0;
        return `
        <tr>
          <td>#${t.trip_id}</td>
          <td>${rider ? rider.full_name : "Rider"}</td>
          <td>${DateTimeUtil.formatDateTime(t.dispatch_time)}</td>
          <td>${Currency.formatPHP(t.expected_cod)}</td>
          <td>${Currency.formatPHP(t.actual_remittance)}</td>
          <td>${Currency.formatPHP(t.variance)}</td>
          <td>${t.trip_status}</td>
        </tr>
      `;
      })
      .join("");

    document.getElementById("report-render-target").innerHTML = `
      <div style="background: white; padding: 20px;">
        <h2 style="font-size: 18px; color: var(--primary-dark); margin-bottom: 6px;">Delivery &amp; COD Remittance Summary (FR-REP-02)</h2>
        <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 16px;">Period: ${startDate} to ${endDate}</p>
        <table class="data-table">
          <thead>
            <tr>
              <th>Trip #</th>
              <th>Rider</th>
              <th>Dispatched</th>
              <th>Expected COD</th>
              <th>Actual Remitted</th>
              <th>Variance</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="7" style="text-align: center;">No trips recorded in this period.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  }

  async generateExpensesReport(startDate, endDate) {
    const expenses = await window.wrsmsDB.getAll("Expenses");
    const filtered = expenses.filter((e) => {
      const d = DateTimeUtil.toDateOnlyStr(e.expense_date);
      return (!startDate || d >= startDate) && (!endDate || d <= endDate);
    });

    let total = 0;
    let rows = filtered
      .map((e) => {
        total += Number(e.amount) || 0;
        return `
        <tr>
          <td>${DateTimeUtil.formatDate(e.expense_date)}</td>
          <td>${e.category}</td>
          <td>${e.description}</td>
          <td>${e.paid_from_drawer ? "Drawer Paid" : "Other"}</td>
          <td><strong>${Currency.formatPHP(e.amount)}</strong></td>
        </tr>
      `;
      })
      .join("");

    document.getElementById("report-render-target").innerHTML = `
      <div style="background: white; padding: 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <div>
            <h2 style="font-size: 18px; color: var(--primary-dark);">Station Expenses Report (FR-REP-02)</h2>
            <p style="font-size: 13px; color: var(--text-muted);">Period: ${startDate} to ${endDate}</p>
          </div>
          <div style="font-size: 16px; font-weight: bold; color: #dc2626;">
            Total Expenses: ${Currency.formatPHP(total)}
          </div>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Description</th>
              <th>Payment Source</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="5" style="text-align: center;">No expenses recorded in this period.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  }

  // Export CSV (Excel-Compatible Standard RFC 4180 with UTF-8 BOM) (FR-REP-05)
  exportCurrentReportCSV() {
    const table = document.querySelector("#report-render-target table");
    if (!table) {
      this.showToast("Please generate a report first.", "warning");
      return;
    }

    let csv = "\uFEFF"; // UTF-8 BOM
    const rows = table.querySelectorAll("tr");

    rows.forEach((tr) => {
      const cols = tr.querySelectorAll("th, td");
      const rowData = [];
      cols.forEach((c) => {
        let text = c.innerText.replace(/"/g, '""').trim();
        rowData.push(`"${text}"`);
      });
      csv += rowData.join(",") + "\r\n";
    });

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `wrsms_report_${document.getElementById("report-type-select").value}_${DateTimeUtil.todayDateStr()}.csv`;
    link.click();
    this.showToast("Report CSV exported.", "success");
  }

  // =========================================================================
  // 11. AUDIT LOGS CONTROLLER (FR-AUD-01, FR-AUD-02)
  // =========================================================================
  async renderAuditLogsTable() {
    const logs = await window.wrsmsDB.getAll("Audit_Logs");
    const filter =
      document.getElementById("audit-filter-action")?.value || "all";

    let list = [...logs].reverse();
    if (filter !== "all") {
      list = list.filter((l) => l.action_type === filter);
    }

    const tbody = document.getElementById("audit-logs-table-body");
    if (list.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">No audit entries found.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map(
        (l) => `
      <tr>
        <td><strong>#${l.log_id}</strong></td>
        <td>${DateTimeUtil.formatDateTime(l.created_at)}</td>
        <td>Admin (#${l.admin_id})</td>
        <td><span class="badge badge-neutral">${l.action_type}</span></td>
        <td>${l.entity_name}</td>
        <td>${l.record_id}</td>
        <td>${l.reason || "-"}</td>
        <td><small style="color: var(--text-muted); font-family: monospace;">${l.after_summary || "-"}</small></td>
      </tr>
    `,
      )
      .join("");
  }

  // (FR-AUD-01, FR-AUD-02)
  // =========================================================================
  // 12. BACKUP & RESTORE CONTROLLER (FR-BKP)
  // =========================================================================
  async renderBackupHistoryTable() {
    const history = await window.wrsmsDB.getAll("Backup_History");
    const tbody = document.getElementById("backup-history-table-body");

    tbody.innerHTML =
      [...history]
        .reverse()
        .map(
          (h) => `
      <tr>
        <td>#${h.backup_id}</td>
        <td>${DateTimeUtil.formatDateTime(h.created_at)}</td>
        <td><code>${h.file_path}</code></td>
        <td><span class="badge ${h.result === "success" ? "badge-success" : "badge-danger"}">${h.result}</span></td>
        <td>${h.notes || "-"}</td>
      </tr>
    `,
        )
        .join("") ||
      '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No backups recorded yet.</td></tr>';
  }

  async checkDailyBackupReminder() {
    // Prompt administrator to create backup if none created today (NFR-REL-04)
    const history = await window.wrsmsDB.getAll("Backup_History");
    const todayStr = DateTimeUtil.todayDateStr();
    const doneToday = history.some(
      (h) =>
        h.created_at &&
        h.created_at.startsWith(todayStr) &&
        h.result === "success",
    );

    //  (NFR-REL-04)
    if (!doneToday) {
      setTimeout(() => {
        this.showToast(
          "Reminder: No database backup has been created today yet",
          "warning",
        );
      }, 2000);
    }
  }

  async createBackup() {
    try {
      const backup = await window.wrsmsDB.generateBackup();

      // 1. Download JSON Backup
      const jsonBlob = new Blob([backup.jsonData], {
        type: "application/json",
      });
      const jsonLink = document.createElement("a");
      jsonLink.href = URL.createObjectURL(jsonBlob);
      jsonLink.download = backup.fileName;
      jsonLink.click();

      // 2. Download SQL DDL/INSERT dump
      const sqlBlob = new Blob([backup.sqlData], { type: "text/plain" });
      const sqlLink = document.createElement("a");
      sqlLink.href = URL.createObjectURL(sqlBlob);
      sqlLink.download = backup.fileName.replace(".json", ".sql");
      setTimeout(() => sqlLink.click(), 400);

      // 3. Download genuine binary SQLite .sqlite file (openable directly in DB Browser for SQLite)
      if (backup.sqliteBinary) {
        const sqliteBlob = new Blob([backup.sqliteBinary], {
          type: "application/x-sqlite3",
        });
        const sqliteLink = document.createElement("a");
        sqliteLink.href = URL.createObjectURL(sqliteBlob);
        sqliteLink.download = backup.fileName.replace(".json", ".sqlite");
        setTimeout(() => sqliteLink.click(), 800);
      }

      this.showToast(
        `Backup created and downloaded (.json, .sql, .sqlite)!`,
        "Success",
      );
      await this.renderBackupHistoryTable();
    } catch (err) {
      this.showToast(`Backup error: ${err.message}`, "danger");
    }
  }

  async downloadSQLiteFile() {
    try {
      const bytes = await window.wrsmsDB.exportBinary();
      const blob = new Blob([bytes], { type: "application/x-sqlite3" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `WRMS-${DateTimeUtil.todayDateStr()}.sqlite`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      this.showToast(`SQLite download error: ${err.message}`, "danger");
    }
  }

  async restoreBackup() {
    const input = document.getElementById("backup-file-input");
    if (!input.files || input.files.length === 0) {
      this.showToast(
        "Please select a JSON or .sqlite backup file first.",
        "warning",
      );
      return;
    }

    const file = input.files[0];
    const reader = new FileReader();

    reader.onload = async (e) => {
      try {
        const fileContent = e.target.result;
        this.openConfirmation(
          "Restore Database Confirmation",
          "WARNING: Restoring will replace station records with the backup data. Your Laravel login is kept. This cannot be undone. Are you sure you want to proceed?",
          false,
          async () => {
            await window.wrsmsDB.restoreFromBackup(fileContent);
            this.showToast(
              "Database successfully restored from backup snapshot!",
              "success",
            );
            await this.refreshAll();
          },
        );
      } catch (err) {
        this.showToast(`Restore failed: ${err.message}`, "danger");
      }
    };

    if (file.name.endsWith(".sqlite") || file.name.endsWith(".db")) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  }

  // =========================================================================
  // 13. MODALS & CONFIRMATION HELPER
  // =========================================================================
  async runSaveAction(button, action) {
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      this.showToast(error.message, "danger");
    } finally {
      button.disabled = false;
    }
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add("active");
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove("active");
  }

  openConfirmation(title, message, requireReason, callback) {
    document.getElementById("confirm-modal-title").textContent = title;
    document.getElementById("confirm-modal-msg").textContent = message;

    const reasonBox = document.getElementById("confirm-reason-box");
    const reasonInput = document.getElementById("confirm-reason-input");

    if (requireReason) {
      reasonBox.style.display = "block";
      reasonInput.value = "";
    } else {
      reasonBox.style.display = "none";
    }

    this.confirmCallback = callback;
    this.openModal("modal-confirmation");
  }

  // =========================================================================
  // 14. EVENT LISTENERS INITIALIZATION
  // =========================================================================
  initEventListeners() {
    // Auth: Login Form
    let isLoggingIn = false;
    const handleLogin = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (isLoggingIn) return;
      isLoggingIn = true;
      const u = (document.getElementById("login-username")?.value || "").trim();
      const p = (document.getElementById("login-password")?.value || "").trim();
      try {
        const replacementField = document.getElementById("login-replacement");
        if (!await window.wrsmsAuth.login(u, p, replacementField.value || undefined)) {
          replacementField.closest(".form-group").hidden = false;
          replacementField.focus();
          this.showAuthError("Replace the default password with at least 8 characters to continue.");
          return;
        }
        replacementField.value = "";
        replacementField.closest(".form-group").hidden = true;
        this.hideAuthError();
        await this.showAppView();
        this.showToast(
          "Authenticated successfully as Administrator.",
          "Success",
        );
      } catch (err) {
        this.showAuthError(err.message);
      } finally {
        isLoggingIn = false;
      }
    };

    const loginForm = document.getElementById("login-form");
    if (loginForm) {
      loginForm.onsubmit = handleLogin;
    }

    // Hide error on typing
    document
      .getElementById("login-username")
      ?.addEventListener("input", () => this.hideAuthError());
    document
      .getElementById("login-password")
      ?.addEventListener("input", () => this.hideAuthError());

    // Logout
    document.getElementById("btn-logout").addEventListener("click", () => {
      window.wrsmsAuth.logout("Signed out.").catch(error => this.showToast(error.message, "danger"));
    });

    window.onAuthLoggedOut = (reason) => {
      this.showAuthView();
      this.showToast(reason, "Warning");
    };

    // Sidebar Navigation Click
    document.querySelectorAll(".sidebar-nav .nav-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        const view = el.getAttribute("data-view");
        if (view) this.switchView(view);
      });
    });

    // Top button New Order
    document
      .getElementById("top-btn-new-order")
      .addEventListener("click", () => {
        this.switchView("pos");
      });

    // Dashboard Range Filter Buttons
    document.querySelectorAll(".dash-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll(".dash-filter-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.renderDashboard(btn.dataset.range);
      });
    });

    document.getElementById("customer-search").addEventListener("input", () => this.renderCustomersTable());

    // POS Search & Category Filter
    document
      .getElementById("pos-search-input")
      ?.addEventListener("input", () => this.renderPOSCatalog());
    document.querySelectorAll(".pos-cat-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll(".pos-cat-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        this.renderPOSCatalog();
      });
    });

    // POS Customer Select change listener
    document
      .getElementById("pos-customer-select")
      ?.addEventListener("change", (e) => {
        this.updatePOSCustomerInfo();
        const orderTypeSelect = document.getElementById("pos-order-type");
        if (orderTypeSelect?.value === "Delivery" && Number(e.target.value) === 0) {
          this.showToast(
            "Delivery orders require a registered customer profile (cannot use Walk-In Guest).",
            "warning",
          );
        }
      });

    // POS Payment Mode Toggle & Order Mode Restrictions
    const cashBtn = document.getElementById("pos-pay-cash-btn");
    const codBtn = document.getElementById("pos-pay-cod-btn");
    const orderTypeSelect = document.getElementById("pos-order-type");

    const updateCodAvailability = () => {
      const isWalkIn = orderTypeSelect?.value === "Walk-In";
      const isDelivery = orderTypeSelect?.value === "Delivery";
      const cashTenderGroup = document.getElementById("pos-cash-tender-group");
      const codNotice = document.getElementById("pos-cod-notice");
      if (codNotice) codNotice.style.display = "none";

      if (isWalkIn) {
        // Walk-In Counter: disable COD (physical cash only)
        if (codBtn) {
          codBtn.disabled = true;
          codBtn.title = "Walk-in counter orders must be paid in physical cash";
          codBtn.style.opacity = "0.5";
          codBtn.style.cursor = "not-allowed";
        }
        if (this.cartPaymentMode === "cod") {
          cashBtn?.click();
        }
      } else if (isDelivery) {
        // Delivery: allow COD only for registered customers
        if (codBtn) {
          codBtn.disabled = false;
          codBtn.title = "";
          codBtn.style.opacity = "1";
          codBtn.style.cursor = "pointer";
        }
        const custVal = Number(document.getElementById("pos-customer-select")?.value) || 0;
        if (!custVal) {
          this.showToast(
            "Delivery orders require a registered customer profile (cannot use Walk-In Guest).",
            "warning",
          );
        }
      } else {
        if (codBtn) {
          codBtn.disabled = false;
          codBtn.title = "";
          codBtn.style.opacity = "1";
          codBtn.style.cursor = "pointer";
        }
      }

      // Physical cash function: show cash tendered input for both Walk-In Counter and Delivery orders
      if (this.cartPaymentMode === "cash") {
        if (cashTenderGroup) cashTenderGroup.style.display = "block";
        document.getElementById("pos-cod-notice").style.display = "none";
      } else {
        if (cashTenderGroup) cashTenderGroup.style.display = "none";
        document.getElementById("pos-cod-notice").style.display = "block";
      }
      this.renderCart();
    };

    orderTypeSelect?.addEventListener("change", updateCodAvailability);
    document.getElementById("pos-delivery-fee").addEventListener("input", () => this.renderCart());

    cashBtn?.addEventListener("click", () => {
      this.cartPaymentMode = "cash";
      cashBtn.className = "btn btn-primary btn-sm";
      codBtn.className = "btn btn-secondary btn-sm";
      document.getElementById("pos-cash-tender-group").style.display = "block";
      const codNotice = document.getElementById("pos-cod-notice");
      if (codNotice) codNotice.style.display = "none";
      document.getElementById("pos-cod-notice").style.display = "none";
      this.calcChange();
    });

    codBtn?.addEventListener("click", () => {
      if (orderTypeSelect?.value === "Walk-In") {
        this.showToast(
          "Walk-In Counter orders cannot use COD (Cash on Delivery). Physical cash is required.",
          "warning",
        );
        return;
      }
      // COD requires a registered customer
      const custVal = Number(document.getElementById("pos-customer-select")?.value) || 0;
      if (!custVal) {
        this.showToast(
          "COD (Cash on Delivery) requires a registered customer profile. Please select a customer.",
          "warning",
        );
        return;
      }
      this.cartPaymentMode = "cod";
      codBtn.className = "btn btn-primary btn-sm";
      cashBtn.className = "btn btn-secondary btn-sm";
      document.getElementById("pos-cash-tender-group").style.display = "none";
      document.getElementById("pos-cod-notice").style.display = "block";
      const codNotice = document.getElementById("pos-cod-notice");
      if (codNotice) codNotice.style.display = "none";
      this.calcChange();
    });

    const accountInput = document.getElementById("pos-on-account");
    const syncAccount = () => {
      cashBtn.disabled = accountInput.checked;
      if (!accountInput.checked) cashBtn.click();
      codBtn.disabled = accountInput.checked || orderTypeSelect.value === "Walk-In";
      document.getElementById("pos-cash-tender-group").style.display = accountInput.checked ? "none" : "block";
      document.getElementById("pos-cod-notice").style.display = "none";
      this.calcChange();
    };
    accountInput.addEventListener("change", syncAccount);
    orderTypeSelect.addEventListener("change", () => { if (accountInput.checked) syncAccount(); });
    updateCodAvailability();

    // Cash Tendered Live Change Calculation
    document
      .getElementById("pos-cash-tendered")
      .addEventListener("input", () => this.calcChange());

    // Apply Discount Button
    document
      .getElementById("pos-btn-discount")
      .addEventListener("click", () => {
        const discStr = prompt(
          "Enter discount amount in PHP (FR-PROD-06):",
          "0.00",
        );
        if (discStr === null) return;
        const disc = Number(discStr);
        if (isNaN(disc) || disc < 0) {
          this.showToast("Invalid discount amount.", "danger");
          return;
        }
        if (disc > 0) {
          const reason = prompt(
            "Mandatory reason for discount override (Logged in Audit Log):",
            "",
          );
          if (!reason) {
            this.showToast(
              "Discount override requires a reason (FR-PROD-06).",
              "danger",
            );
            return;
          }
          this.cartDiscount = Currency.toCentavos(disc);
          this.cartDiscountReason = reason;
        } else {
          this.cartDiscount = 0;
          this.cartDiscountReason = "";
        }
        this.renderCart();
      });

    // POS Submit Order
    document
      .getElementById("pos-btn-submit-order")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.submitPOSOrder()));

    // Orders Filter & Search
    document
      .getElementById("orders-search")
      ?.addEventListener("input", () => this.renderOrdersTable());
    document
      .getElementById("orders-status-filter")
      ?.addEventListener("change", () => this.renderOrdersTable());

    // Product Modal
    document.getElementById("btn-add-product").addEventListener("click", () => {
      document.getElementById("modal-product-title").textContent =
        "Add New Product";
      document.getElementById("prod-id").value = "";
      document.getElementById("prod-name").value = "";
      document.getElementById("prod-unit").value = "";
      document.getElementById("prod-price").value = "";
      document.getElementById("prod-deposit").value = "0";
      document.getElementById("prod-min-stock").value = "10";
      document.getElementById("prod-tracks-stock").value = "1";
      document.getElementById("prod-active").value = "1";
      this.openModal("modal-product");
    });
    document
      .getElementById("btn-save-product")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.saveProduct()));

    // Customer Modal
    document
      .getElementById("btn-add-customer")
      .addEventListener("click", () => {
        document.getElementById("modal-customer-title").textContent =
          "Register Customer Profile";
        document.getElementById("cust-id").value = "";
        document.getElementById("cust-credit-limit").value = "0";
        document.getElementById("cust-name").value = "";
        document.getElementById("cust-phone").value = "";
        document.getElementById("cust-address").value = "";
        document.getElementById("cust-landmark").value = "";
        document.getElementById("cust-containers-held").value = "0";
        document.getElementById("cust-active").value = "1";
        this.openModal("modal-customer");
      });
    document
      .getElementById("btn-save-customer")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.saveCustomer()));
    document
      .getElementById("pos-btn-add-customer")
      ?.addEventListener("click", () => {
        document.getElementById("btn-add-customer").click();
      });

    // Delivery Riders Modal & Quick Add
    document
      .getElementById("btn-add-rider")
      ?.addEventListener("click", () => this.openRiderModal());
    document
      .getElementById("btn-quick-add-rider")
      ?.addEventListener("click", () => this.openRiderModal(true));
    document
      .getElementById("btn-save-rider")
      ?.addEventListener("click", () => this.saveRider());

    // Inventory: Refill, Container Edit, Stock Adjustment & Reset
    document
      .getElementById("btn-record-refill")
      .addEventListener("click", () => this.openRefillModal());
    document
      .getElementById("btn-submit-refill")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.recordRefillProduction()));
    document
      .getElementById("btn-edit-containers")
      ?.addEventListener("click", () => this.openEditContainersModal());
    document
      .getElementById("btn-save-edit-containers")
      ?.addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.saveEditContainers()));
    document
      .getElementById("btn-manual-stock-adjust")
      .addEventListener("click", () => this.openStockAdjustModal());
    document
      .getElementById("btn-submit-stock-adjust")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.submitStockAdjustment()));

    // Delivery: Create Trip & Reconcile
    document
      .getElementById("btn-create-trip")
      .addEventListener("click", () => this.openCreateTripModal());
    document
      .getElementById("btn-submit-create-trip")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.submitCreateTrip()));
    document
      .getElementById("btn-submit-reconcile-trip")
      .addEventListener("click", event => this.runSaveAction(event.currentTarget, () => this.submitReconcileTrip()));

    // Refunds, Expenses & Closing
    document.getElementById("btn-cash-refund").addEventListener("click", event =>
      this.runSaveAction(event.currentTarget, () => this.openCashRefundModal()));
    document.getElementById("btn-save-cash-refund").addEventListener("click", event =>
      this.runSaveAction(event.currentTarget, () => this.saveCashRefund()));
    document
      .getElementById("btn-add-expense")
      .addEventListener("click", () => this.openExpenseModal());
    document
      .getElementById("btn-submit-expense")
      .addEventListener("click", () => this.saveExpense());
    document
      .getElementById("btn-perform-closing")
      .addEventListener("click", () => this.openClosingModal());
    document
      .getElementById("btn-submit-daily-closing")
      .addEventListener("click", () => this.finalizeDailyClosing());

    // Reports
    document
      .getElementById("btn-generate-report")
      .addEventListener("click", () => this.generateReport());
    document
      .getElementById("btn-export-csv")
      .addEventListener("click", () => this.exportCurrentReportCSV());
    document
      .getElementById("btn-print-report")
      .addEventListener("click", () => window.print());

    // Audit Filter & Reset
    document
      .getElementById("audit-filter-action")
      ?.addEventListener("change", () => this.renderAuditLogsTable());

    // Backup & Restore
    document
      .getElementById("btn-create-backup-now")
      .addEventListener("click", () => this.createBackup());
    document
      .getElementById("btn-download-sqlite")
      .addEventListener("click", () => this.downloadSQLiteFile());
    const fileInput = document.getElementById("backup-file-input");
    const restoreBtn = document.getElementById("btn-restore-backup-now");
    fileInput.addEventListener("change", () => {
      restoreBtn.disabled = !fileInput.files.length;
    });
    restoreBtn.addEventListener("click", () => this.restoreBackup());

    // Change Password Form
    document
      .getElementById("form-change-password")
      .addEventListener("submit", async (e) => {
        e.preventDefault();
        const current = document.getElementById("pw-current").value;
        const newP = document.getElementById("pw-new").value;
        const confirmP = document.getElementById("pw-confirm").value;

        if (newP !== confirmP) {
          this.showToast("New passwords do not match.", "danger");
          return;
        }

        try {
          await window.wrsmsAuth.changePassword(current, newP);
          this.showToast("Password changed successfully!", "success");
          document.getElementById("form-change-password").reset();
        } catch (err) {
          this.showToast(err.message, "danger");
        }
      });

    // Confirmation Modal Proceed Button
    document
      .getElementById("confirm-btn-proceed")
      .addEventListener("click", () => {
        const reasonBox = document.getElementById("confirm-reason-box");
        const reasonInput = document.getElementById("confirm-reason-input");

        if (reasonBox.style.display !== "none" && !reasonInput.value.trim()) {
          this.showToast(
            "Please enter a mandatory reason for this action.",
            "danger",
          );
          return;
        }

        const reason = reasonInput.value.trim();
        this.closeModal("modal-confirmation");
        if (this.confirmCallback) {
          const callback = this.confirmCallback;
          this.confirmCallback = null;
          Promise.resolve().then(() => callback(reason)).catch(error => {
            this.showToast(error.message, "danger");
          });
        }
      });
  }
}

// Boot application upon DOM ready
window.addEventListener("DOMContentLoaded", async () => {
  window.wrsmsApp = new WRSMSApp();
  try {
    await window.wrsmsDB.init();
    await window.wrsmsApp.init();
  } catch (error) {
    window.wrsmsApp.showAuthError(error.message);
  }
});
