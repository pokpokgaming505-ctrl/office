// Main OrderFlow Desk Application Controller
(() => {
  const STATUS_META = [
    { key: "all", label: "All Orders", dot: "#2563eb" },
    { key: "Confirmed", label: "Confirmed", dot: "#059669" },
    { key: "FollowUp", label: "Follow Up", dot: "#d97706" },
    { key: "Cancelled", label: "Cancelled", dot: "#e11d48" },
    { key: "Abandoned", label: "Abandoned", dot: "#7c3aed" },
    { key: "discounted", label: "Discounted", dot: "#0d9488" }
  ];

  const RATING_META = {
    100: { label: "100% Best", badgeClass: "badge-rating-100", btnClass: "active-emerald" },
    75: { label: "75% Good", badgeClass: "badge-rating-75", btnClass: "active-teal" },
    50: { label: "50% Avg", badgeClass: "badge-rating-50", btnClass: "active-amber" },
    25: { label: "25% Worst", badgeClass: "badge-rating-25", btnClass: "active-rose" }
  };

  const STATUS_BTN_CLASSES = {
    Pending: "active-slate",
    FollowUp: "active-amber",
    Confirmed: "active-emerald",
    ReadyToShip: "active-indigo",
    Cancelled: "active-rose",
    Abandoned: "active-purple"
  };

  const state = {
    orders: [],
    deleted: {},
    priceTemplates: [],
    discountTemplates: [],
    deliveryTemplates: [],
    productTemplates: [],
    noteTemplates: [],
    settings: window.OrderSync.loadSettings(),
    passphrase: "",
    sessionOnly: false,
    autoLockMinutes: 5,
    inMemoryLockedEnvelope: null,
    autoLockTimer: null,
    lastSavePromise: Promise.resolve(),
    lastEscAt: 0,
    sourceTab: "all",
    dateRange: "7days",
    customStart: "",
    customEnd: "",
    categoryFilter: "all",
    searchQuery: "",
    aiPreviewOrders: [],
    bgAiJobs: 0,
    pdfRange: "today",
    syncTimer: null,
    fieldStatus: "Pending",
    fieldCustomerType: "new",
    fieldRating: 100,
    qa: {
      mode: "detailed",
      status: "Confirmed",
      customerType: "new",
      rating: 100,
      zone: "inside",
      selectedLabel: ""
    },
    activeVoice: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function fmtTaka(n) {
    return `৳${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
  }

  function calcNet(order) {
    const p = Number(order.price) || 0;
    const del = Number(order.deliveryFee) || 0;
    const disc = Number(order.discount) || 0;
    return Math.max(0, p + del - disc);
  }

  function generateOrderId() {
    const rand = Math.floor(1000 + Math.random() * 9000);
    const ts = Date.now().toString(36).slice(-4).toUpperCase();
    return `ORD-${ts}${rand}`;
  }

  function toLocalInputDatetime(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtDateDisplay(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  }

  function showToast(msg, type = "info") {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function openModal(id) {
    $(id).classList.add("open");
  }

  function closeModal(id) {
    if (id === "quickAddModal" || id === "orderModal") stopVoiceDictation();
    $(id).classList.remove("open");
  }

  function getEntrySource(order) {
    if (order?.entrySource === "quick" || order?.entrySource === "full") return order.entrySource;
    const pLen = String(order?.phone || "").length;
    if (
      pLen === 4 ||
      order?.deliveryZone === "unspecified" ||
      order?.notes === "Quick Add" ||
      order?.notes === "Express Quick Add"
    ) {
      return "quick";
    }
    return "full";
  }

  // Phone Index for Automatic Regular / Repeat Customer Detection
  function getPhoneStatsMap() {
    const map = new Map();
    for (const o of state.orders) {
      const p = window.OrderAI.normalizePhone(o.phone);
      if (!p || p.length < 7) continue;
      if (!map.has(p)) map.set(p, { count: 0, hasRegularFlag: false, names: new Set() });
      const entry = map.get(p);
      entry.count++;
      if (o.regularCustomer) entry.hasRegularFlag = true;
      if (o.customerName) entry.names.add(o.customerName);
    }
    return map;
  }

  function isRepeatOrRegular(order, phoneMap) {
    if (order.regularCustomer) return { isReg: true, count: phoneMap.get(window.OrderAI.normalizePhone(order.phone))?.count || 1 };
    const p = window.OrderAI.normalizePhone(order.phone);
    if (!p) return { isReg: false, count: 0 };
    const entry = phoneMap.get(p);
    if (entry && (entry.count > 1 || entry.hasRegularFlag)) {
      return { isReg: true, count: entry.count };
    }
    return { isReg: false, count: entry?.count || 0 };
  }

  // Date Range Filtering
  function filterByDateRange(orders, rangeKey, customStart, customEnd) {
    if (rangeKey === "all") return orders;

    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    let start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    let end = endOfToday;

    if (rangeKey === "7days") {
      start.setDate(start.getDate() - 6);
    } else if (rangeKey === "30days") {
      start.setDate(start.getDate() - 29);
    } else if (rangeKey === "3months") {
      start.setDate(start.getDate() - 89);
    } else if (rangeKey === "custom") {
      if (customStart) start = new Date(`${customStart}T00:00:00`);
      else start = new Date(0);
      if (customEnd) end = new Date(`${customEnd}T23:59:59`);
    }

    const sMs = start.getTime();
    const eMs = end.getTime();
    return orders.filter((o) => {
      const t = new Date(o.orderDate || o.createdAt).getTime();
      return t >= sMs && t <= eMs;
    });
  }

  function filterByCategoryAndSearch(orders, category, query, phoneMap) {
    return orders.filter((o) => {
      if (category === "discounted" && !(Number(o.discount) > 0)) return false;
      else if (category === "abandoned_recovered" && !o.abandonedConverted) return false;
      else if (category === "regular" && !isRepeatOrRegular(o, phoneMap).isReg) return false;
      else if (category === "dhaka_in" && !(o.deliveryZone === "inside" || Number(o.deliveryFee) === 60)) return false;
      else if (category === "dhaka_out" && !(o.deliveryZone === "outside" || Number(o.deliveryFee) === 120)) return false;
      else if (
        ["Pending", "FollowUp", "Confirmed", "ReadyToShip", "Cancelled", "Abandoned"].includes(category) &&
        o.status !== category
      ) {
        return false;
      }

      if (query) {
        const q = window.OrderAI.normalizeDigits(query).toLowerCase().trim();
        const qDigits = q.replace(/\D/g, "");
        const phoneDigits = window.OrderAI.normalizePhone(o.phone);
        const rMeta = o.customerRating ? RATING_META[Number(o.customerRating)] : null;
        const hay = window.OrderAI.normalizeDigits(
          `${o.id} ${o.customerName} ${o.phone} ${phoneDigits} ${o.address} ${o.product} ${o.notes} ${rMeta ? rMeta.label : ""}`
        ).toLowerCase();
        const textMatch = hay.includes(q);
        const digitMatch = qDigits.length > 0 && phoneDigits.includes(qDigits);
        if (!textMatch && !digitMatch) return false;
      }
      return true;
    });
  }

  // Persistence, Encryption & Cloud Sync
  function setSyncIndicator(status, text) {
    const dot = $("syncDot");
    dot.className = `sync-dot ${status}`;
    $("syncStatusText").textContent = text;
  }

  function updateSecurityIndicator() {
    const pill = $("securityPill");
    const dot = $("securityDot");
    const txt = $("securityStatusText");
    if (state.passphrase && state.sessionOnly) {
      pill.className = "sync-pill sec-office";
      dot.textContent = "🛡️";
      txt.textContent = "Office E2E";
    } else if (state.passphrase) {
      pill.className = "sync-pill sec-protected";
      dot.textContent = "🔒";
      txt.textContent = "E2E Encrypted";
    } else {
      pill.className = "sync-pill sec-warn";
      dot.textContent = "🔓";
      txt.textContent = "Unprotected";
    }
  }

  function buildVaultSnapshot() {
    return {
      orders: state.orders,
      deleted: state.deleted,
      priceTemplates: state.priceTemplates,
      discountTemplates: state.discountTemplates,
      deliveryTemplates: state.deliveryTemplates,
      productTemplates: state.productTemplates,
      noteTemplates: state.noteTemplates,
      settings: state.settings
    };
  }

  function persistLocalAndQueueSync() {
    state.orders.sort(
      (a, b) => new Date(b.orderDate || b.createdAt).getTime() - new Date(a.orderDate || a.createdAt).getTime()
    );

    if (state.passphrase) {
      if (state.sessionOnly) {
        window.OrderSync.clearPlaintextKeys();
        localStorage.removeItem(window.OrderSync.KEYS.VAULT);
      } else {
        const snap = buildVaultSnapshot();
        const pass = state.passphrase;
        state.lastSavePromise = state.lastSavePromise
          .catch(() => {})
          .then(() => window.OrderSync.saveEncryptedLocalVault(snap, pass));
      }
    } else {
      window.OrderSync.saveOrders(state.orders);
      window.OrderSync.saveDeletedMap(state.deleted);
      window.OrderSync.savePriceTemplates(state.priceTemplates);
      window.OrderSync.saveDiscountTemplates(state.discountTemplates);
      window.OrderSync.saveDeliveryTemplates(state.deliveryTemplates);
      window.OrderSync.saveProductTemplates(state.productTemplates);
      window.OrderSync.saveNoteTemplates(state.noteTemplates);
      window.OrderSync.saveSettings(state.settings);
    }

    if (state.settings.syncMode !== "local" && state.settings.githubToken) {
      if (!state.passphrase) {
        setSyncIndicator("error", "Passkey Needed");
        return;
      }
      setSyncIndicator("syncing", "Syncing...");
      clearTimeout(state.syncTimer);
      state.syncTimer = setTimeout(() => {
        runCloudSync(true);
      }, 900);
    } else {
      setSyncIndicator("local", "Local Only");
    }
  }

  async function runCloudSync(silent = false) {
    if (state.settings.syncMode === "local" || !state.settings.githubToken) {
      setSyncIndicator("local", "Local Only");
      if (!silent) showToast("Cloud sync is not configured yet. Opening Settings...", "warn");
      return;
    }
    if (!state.passphrase) {
      setSyncIndicator("error", "Passkey Needed");
      if (!silent) {
        showToast("Set a Master Passkey first so data stays encrypted on GitHub!", "warn");
        openSecurityModal();
      }
      return;
    }
    setSyncIndicator("syncing", "Syncing...");
    try {
      await state.lastSavePromise.catch(() => {});
      const merged = await window.OrderSync.syncBidirectional(
        state.settings,
        state.orders,
        state.deleted,
        state.priceTemplates,
        state.noteTemplates,
        state.passphrase,
        !state.sessionOnly,
        state.discountTemplates,
        {
          deliveryTemplates: state.deliveryTemplates,
          productTemplates: state.productTemplates
        }
      );
      state.orders = merged.orders;
      state.deleted = merged.deleted;
      if (Array.isArray(merged.priceTemplates)) state.priceTemplates = merged.priceTemplates;
      if (Array.isArray(merged.discountTemplates)) state.discountTemplates = merged.discountTemplates;
      if (Array.isArray(merged.deliveryTemplates)) state.deliveryTemplates = merged.deliveryTemplates;
      if (Array.isArray(merged.productTemplates)) state.productTemplates = merged.productTemplates;
      if (Array.isArray(merged.noteTemplates)) state.noteTemplates = merged.noteTemplates;
      renderAll();
      setSyncIndicator("synced", "E2E Synced");
      if (!silent) showToast("Encrypted sync with GitHub complete!", "success");
    } catch (err) {
      setSyncIndicator("error", "Sync Error");
      if (!silent) showToast(`Sync failed: ${err.message}`, "error");
    }
  }

  // Vault Lock / Unlock & Auto-Lock Protection
  function switchLockTab(tab) {
    const isUnlock = tab === "unlock";
    $("lockUnlockForm").style.display = isUnlock ? "flex" : "none";
    $("lockOfficeForm").style.display = isUnlock ? "none" : "flex";
    $("lockModeTabs").querySelectorAll("[data-lock-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-lock-tab") === tab);
    });
    $("lockErrorMsg").textContent = "";
    $("lockOfficeErrorMsg").textContent = "";
    setTimeout(() => {
      if (isUnlock) $("lockPasskeyInput").focus();
      else $("lockSetupCodeInput").focus();
    }, 40);
  }

  function showLockScreen(tab = "unlock") {
    document.body.classList.add("vault-locked");
    $("vaultLockScreen").classList.add("open");
    $("vaultLockScreen").setAttribute("aria-hidden", "false");
    switchLockTab(tab);
  }

  function hideLockScreen() {
    document.body.classList.remove("vault-locked");
    $("vaultLockScreen").classList.remove("open");
    $("vaultLockScreen").setAttribute("aria-hidden", "true");
  }

  function clearDomSensitiveViews() {
    stopVoiceDictation();
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
    $("ordersTableBody").innerHTML = "";
    $("mobileCards").innerHTML = "";
    $("kpiStrip").innerHTML = "";
    $("filteredSummaryStrip").innerHTML = "";
    $("aiPasteInput").value = "";
    $("aiVoiceStatus").textContent = "";
    $("aiPreviewBox").style.display = "none";
    $("aiPreviewBox").innerHTML = "";
    $("qaAiInput").value = "";
    $("qaAiVoiceStatus").textContent = "";
    $("pdfPreviewStage").innerHTML = "";
    $("printArea").innerHTML = "";
    $("secSetupKeyBox").value = "";
  }

  function resetAutoLockTimer() {
    clearTimeout(state.autoLockTimer);
    if (!state.passphrase || state.autoLockMinutes <= 0) return;
    if (document.body.classList.contains("vault-locked")) return;
    state.autoLockTimer = setTimeout(() => {
      lockWorkspace(true);
    }, state.autoLockMinutes * 60 * 1000);
  }

  async function lockWorkspace(fromAutoLock = false) {
    if (!state.passphrase) {
      if (state.orders.length === 0 && !window.OrderSync.hasLocalVault()) {
        showLockScreen("office");
        return;
      }
      showToast("Set a Master Passkey first to lock & encrypt your orders!", "warn");
      openSecurityModal();
      return;
    }

    clearTimeout(state.autoLockTimer);
    clearTimeout(state.syncTimer);
    await state.lastSavePromise.catch(() => {});

    const snap = buildVaultSnapshot();
    const pass = state.passphrase;
    try {
      state.inMemoryLockedEnvelope = await window.OrderSecurity.encryptJson(snap, pass);
      if (!state.sessionOnly) {
        await window.OrderSync.saveEncryptedLocalVault(snap, pass);
      }
    } catch {
      // Fallback safely
    }

    state.passphrase = "";
    state.orders = [];
    state.deleted = {};
    state.priceTemplates = window.OrderSync.loadPriceTemplates();
    state.discountTemplates = window.OrderSync.loadDiscountTemplates();
    state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
    state.productTemplates = window.OrderSync.loadProductTemplates();
    state.noteTemplates = window.OrderSync.loadNoteTemplates();
    window.OrderAI.clearKeyCooldowns();
    state.settings = {
      appTitle: "Personal Workspace",
      agentName: "",
      geminiKey: "",
      geminiKey2: "",
      geminiKey3: "",
      geminiKey4: "",
      geminiModel: "gemini-3.8-flash",
      syncMode: "local",
      githubToken: "",
      gistId: "",
      githubRepo: "",
      githubPath: "data/orders.json",
      insideDhakaFee: 60,
      outsideDhakaFee: 120
    };

    clearDomSensitiveViews();
    updateSecurityIndicator();
    showLockScreen("unlock");
    if (fromAutoLock) {
      $("lockErrorMsg").textContent = "Locked automatically due to inactivity.";
    }
  }

  function applyUnlockedPayload(payload, passphrase, sessionOnly) {
    state.passphrase = passphrase;
    state.sessionOnly = Boolean(sessionOnly);
    state.orders = Array.isArray(payload.orders) ? payload.orders : [];
    state.deleted = payload.deleted || {};
    state.priceTemplates = Array.isArray(payload.priceTemplates)
      ? payload.priceTemplates
      : window.OrderSync.loadPriceTemplates();
    state.discountTemplates = Array.isArray(payload.discountTemplates)
      ? payload.discountTemplates
      : window.OrderSync.loadDiscountTemplates();
    state.deliveryTemplates = Array.isArray(payload.deliveryTemplates)
      ? payload.deliveryTemplates
      : window.OrderSync.loadDeliveryTemplates();
    state.productTemplates = Array.isArray(payload.productTemplates)
      ? payload.productTemplates
      : window.OrderSync.loadProductTemplates();
    state.noteTemplates = Array.isArray(payload.noteTemplates)
      ? payload.noteTemplates
      : window.OrderSync.loadNoteTemplates();
    if (payload.settings) {
      state.settings = { ...state.settings, ...payload.settings };
    }
    state.inMemoryLockedEnvelope = null;

    hideLockScreen();
    renderAll();
    resetAutoLockTimer();
  }

  function openSecurityModal() {
    const meta = window.OrderSync.loadVaultMeta();
    $("secNewPasskey").value = "";
    $("secConfirmPasskey").value = "";
    $("secImportPasskey").value = "";
    $("secSetupKeyBox").value = "";
    $("secDeviceMode").value = state.sessionOnly || !meta.rememberOnDevice ? "office" : "personal";
    $("secAutoLockMins").value = String(state.autoLockMinutes ?? meta.autoLockMinutes ?? 5);

    const banner = $("secStatusBanner");
    if (state.passphrase && state.sessionOnly) {
      banner.className = "alert-box alert-info";
      banner.innerHTML = `<strong>Office PC Session Mode Active:</strong> আপনার ডেটা ও টোকেন শুধু RAM-এ আছে এবং GitHub-এ <strong>AES-256-GCM</strong> এনক্রিপ্টেড হয়ে সেভ হচ্ছে। ট্যাব বন্ধ করলে বা Clear PC চাপলে সব মুছে যাবে।`;
    } else if (state.passphrase) {
      banner.className = "alert-box alert-info";
      banner.innerHTML = `<strong>Vault Protected (AES-256-GCM):</strong> ব্রাউজার এবং GitHub-এর সব অর্ডার, নাম্বার ও API Key এনক্রিপ্টেড অবস্থায় আছে।`;
    } else {
      banner.className = "alert-box alert-warn";
      banner.innerHTML = `<strong>Security Notice:</strong> এখন কোনো Master Passkey সেট করা নেই। নিচে Passkey সেট করলে আপনার সব ডেটা ও GitHub Sync <strong>AES-256-GCM</strong> এনক্রিপশন দিয়ে লক হয়ে যাবে।`;
    }

    openModal("securityModal");
  }

  // Rendering
  function renderBrandAndConfig() {
    updateSecurityIndicator();
    const title = state.settings.appTitle || "Personal Workspace";
    $("appTitleDisplay").textContent = title;
    document.title = title;
    $("agentSubtitle").textContent = state.settings.agentName
      ? `${state.settings.agentName} • Personal Panel`
      : "Personal Order Tracker";

    const initials = title
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || "")
      .join("") || "OF";
    $("brandMark").textContent = initials;

    const keyCount = window.OrderAI.getConfiguredKeys(state.settings).length;
    if (keyCount > 0) {
      const slotInfo = keyCount > 1 ? `${keyCount} Accounts Failover • ${state.settings.geminiModel}` : state.settings.geminiModel;
      $("aiEngineStatus").textContent = `Gemini AI (${slotInfo}) Ready`;
    } else {
      $("aiEngineStatus").textContent = "Smart Local Parser Ready (Add Gemini Keys in Settings for AI)";
    }

    if (state.settings.syncMode === "local" || !state.settings.githubToken) {
      setSyncIndicator("local", "Local Only");
    }
  }

  function renderKpiStrip(dateFilteredOrders) {
    const counts = {
      all: dateFilteredOrders.length,
      Confirmed: 0,
      FollowUp: 0,
      Cancelled: 0,
      Abandoned: 0,
      discounted: 0
    };
    const amounts = {
      all: 0,
      Confirmed: 0,
      FollowUp: 0,
      Cancelled: 0,
      Abandoned: 0,
      discounted: 0
    };

    for (const o of dateFilteredOrders) {
      const net = calcNet(o);
      const disc = Number(o.discount) || 0;
      if (o.status !== "Cancelled" && o.status !== "Abandoned") {
        amounts.all += net;
      }
      if (counts[o.status] !== undefined) {
        counts[o.status]++;
        amounts[o.status] += net;
      }
      if (disc > 0) {
        counts.discounted++;
        amounts.discounted += disc;
      }
    }

    $("kpiStrip").innerHTML = STATUS_META.map((item) => {
      const active = state.categoryFilter === item.key ? "active" : "";
      const subText =
        item.key === "discounted"
          ? `Disc: ${fmtTaka(amounts.discounted)}`
          : fmtTaka(amounts[item.key] || 0);
      return `
        <button type="button" class="kpi-card ${active}" data-kpi-filter="${item.key}">
          <div class="kpi-top">
            <span class="kpi-label">${esc(item.label)}</span>
            <span class="kpi-dot" style="background:${item.dot};"></span>
          </div>
          <div class="kpi-value">${counts[item.key] || 0}</div>
          <div class="kpi-sub">${esc(subText)}</div>
        </button>
      `;
    }).join("");
  }

  function renderSummaryStrip(filteredOrders, phoneMap) {
    let totalNet = 0;
    let totalDisc = 0;
    let dhakaIn = 0;
    let dhakaOut = 0;
    let regularCount = 0;
    let bonusCount = 0;

    for (const o of filteredOrders) {
      if (o.status !== "Cancelled" && o.status !== "Abandoned") {
        totalNet += calcNet(o);
      }
      totalDisc += Number(o.discount) || 0;
      if (o.deliveryZone === "inside" || Number(o.deliveryFee) === 60) dhakaIn++;
      else if (o.deliveryZone === "outside" || Number(o.deliveryFee) === 120) dhakaOut++;
      if (isRepeatOrRegular(o, phoneMap).isReg) regularCount++;
      if (o.abandonedConverted && (o.status === "Confirmed" || o.status === "ReadyToShip")) bonusCount++;
    }

    $("filteredSummaryStrip").innerHTML = `
      <div class="summary-metrics">
        <span class="summary-metric">Showing: <strong>${filteredOrders.length}</strong> orders</span>
        <span class="summary-metric">Active Value: <strong>${fmtTaka(totalNet)}</strong></span>
        <span class="summary-metric">Discounts: <strong>${fmtTaka(totalDisc)}</strong></span>
        <span class="summary-metric">Dhaka (৳60): <strong>${dhakaIn}</strong> &bull; Outside (৳120): <strong>${dhakaOut}</strong></span>
        <span class="summary-metric">Regular ★: <strong>${regularCount}</strong></span>
        <span class="summary-metric">Aband. Bonus 💎: <strong>${bonusCount}</strong></span>
      </div>
      <div style="font-size:11.5px;color:var(--text-muted);">
        Click any status dropdown to update live
      </div>
    `;
  }

  function statusOptionsHtml(current) {
    const opts = [
      { v: "Pending", t: "Pending" },
      { v: "FollowUp", t: "Follow Up" },
      { v: "Confirmed", t: "Confirmed" },
      { v: "ReadyToShip", t: "Ready to Ship" },
      { v: "Cancelled", t: "Cancelled" },
      { v: "Abandoned", t: "Abandoned" }
    ];
    return opts
      .map((o) => `<option value="${o.v}" ${o.v === current ? "selected" : ""}>${o.t}</option>`)
      .join("");
  }

  function renderOrdersList(filteredOrders, phoneMap) {
    const tbody = $("ordersTableBody");
    const mobile = $("mobileCards");
    const empty = $("emptyState");

    if (!filteredOrders.length) {
      tbody.innerHTML = "";
      mobile.innerHTML = "";
      empty.style.display = "flex";
      return;
    }

    empty.style.display = "none";

    // Desktop table rows
    tbody.innerHTML = filteredOrders
      .map((o) => {
        const regInfo = isRepeatOrRegular(o, phoneMap);
        const disc = Number(o.discount) || 0;
        const del = Number(o.deliveryFee) || 0;
        const net = calcNet(o);
        const isQuickEntry = getEntrySource(o) === "quick";
        const isExpress = o.deliveryZone === "unspecified";
        const isInside = o.deliveryZone === "inside" || del === 60;
        const rMeta = o.customerRating ? RATING_META[Number(o.customerRating)] : null;
        const phoneStr = String(o.phone || "");
        const phoneHtml =
          phoneStr.length === 4
            ? `<span class="cust-phone" style="cursor:default;text-decoration:none;">•••• ${esc(phoneStr)}</span>`
            : `<a class="cust-phone" href="tel:${esc(phoneStr)}">${esc(phoneStr || "No Phone")}</a>`;
        const zoneBadgeHtml = isExpress
          ? `<span class="badge badge-express" style="margin-top:4px;">⚡ Express Quick</span>`
          : `<span class="badge ${isInside ? "badge-dhaka-in" : "badge-dhaka-out"}" style="margin-top:4px;">${isInside ? "Inside Dhaka" : "Outside Dhaka"} (${fmtTaka(del)})</span>`;
        const isZeroLog = isExpress && Number(o.price) === 0 && del === 0;

        return `
          <tr data-order-id="${esc(o.id)}">
            <td>
              <div style="font-weight:600;font-size:12.5px;">${esc(fmtDateDisplay(o.orderDate || o.createdAt))}</div>
              <div style="font-size:11px;color:var(--text-muted);">${esc(o.id)}</div>
            </td>
            <td>
              <div class="cust-name">
                <span>${esc(o.customerName)}</span>
                ${isQuickEntry && !isExpress ? `<span class="badge badge-express">⚡ Quick</span>` : ""}
                ${regInfo.isReg ? `<span class="badge badge-regular" title="Previous orders: ${regInfo.count}">★ Regular${regInfo.count > 1 ? ` (${regInfo.count}x)` : ""}</span>` : ""}
                ${o.abandonedConverted ? `<span class="badge badge-bonus">💎 Aband. Bonus</span>` : ""}
                ${rMeta ? `<span class="badge ${rMeta.badgeClass}">${esc(rMeta.label)}</span>` : ""}
              </div>
              ${phoneHtml}
            </td>
            <td>
              <div class="cust-address">${esc(o.address)}</div>
              ${zoneBadgeHtml}
            </td>
            <td>
              <div class="money-main">${isZeroLog ? "Log Only" : fmtTaka(o.price)}</div>
              <span class="product-pill">${esc(o.product || "Trimmer")}</span>
              ${o.notes ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;max-width:220px;">${esc(o.notes)}</div>` : ""}
            </td>
            <td>
              <div class="money-main">${isZeroLog && disc === 0 ? "—" : fmtTaka(net)}</div>
              ${disc > 0 ? `<span class="badge badge-discount" style="margin-top:3px;">Disc -${fmtTaka(disc)}</span>` : `<div class="money-sub">${isZeroLog ? "Note entry" : "No discount"}</div>`}
            </td>
            <td>
              <select class="status-select status-${esc(o.status)}" data-inline-status="${esc(o.id)}" aria-label="Change order status">
                ${statusOptionsHtml(o.status)}
              </select>
            </td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-id="${esc(o.id)}">${isQuickEntry ? "Fill Full" : "Edit"}</button>
                <button type="button" class="btn btn-ghost btn-sm" style="color:var(--rose);" data-delete-id="${esc(o.id)}" title="Delete">✕</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    // Mobile / Google Pixel cards
    mobile.innerHTML = filteredOrders
      .map((o) => {
        const regInfo = isRepeatOrRegular(o, phoneMap);
        const disc = Number(o.discount) || 0;
        const del = Number(o.deliveryFee) || 0;
        const net = calcNet(o);
        const isQuickEntry = getEntrySource(o) === "quick";
        const isExpress = o.deliveryZone === "unspecified";
        const isInside = o.deliveryZone === "inside" || del === 60;
        const rMeta = o.customerRating ? RATING_META[Number(o.customerRating)] : null;
        const phoneStr = String(o.phone || "");
        const phoneHtml =
          phoneStr.length === 4
            ? `<span class="cust-phone" style="cursor:default;text-decoration:none;">•••• ${esc(phoneStr)}</span>`
            : `<a class="cust-phone" href="tel:${esc(phoneStr)}">${esc(phoneStr || "No Phone")}</a>`;
        const isZeroLog = isExpress && Number(o.price) === 0 && del === 0;
        const zoneBadgeMobile = isExpress
          ? `<span class="badge badge-express">⚡ Express</span>`
          : `<span class="badge ${isInside ? "badge-dhaka-in" : "badge-dhaka-out"}">${isInside ? "Dhaka" : "Outside"} ${fmtTaka(del)}</span>`;

        return `
          <article class="order-card" data-order-id="${esc(o.id)}">
            <div class="order-card-head">
              <div>
                <div class="cust-name">
                  <span>${esc(o.customerName)}</span>
                  ${isQuickEntry && !isExpress ? `<span class="badge badge-express">⚡ Quick</span>` : ""}
                  ${regInfo.isReg ? `<span class="badge badge-regular">★ Regular${regInfo.count > 1 ? ` (${regInfo.count}x)` : ""}</span>` : ""}
                  ${o.abandonedConverted ? `<span class="badge badge-bonus">💎 Aband. Bonus</span>` : ""}
                  ${rMeta ? `<span class="badge ${rMeta.badgeClass}">${esc(rMeta.label)}</span>` : ""}
                </div>
                ${phoneHtml}
              </div>
              <div style="text-align:right;">
                <div class="money-main" style="font-size:15px;">${isZeroLog ? "Log Only" : fmtTaka(net)}</div>
                <div style="font-size:11px;color:var(--text-muted);">${esc(fmtDateDisplay(o.orderDate || o.createdAt))}</div>
              </div>
            </div>

            <div style="font-size:12.5px;color:var(--text-secondary);">${esc(o.address)}</div>

            <div class="order-card-meta">
              <span class="product-pill" style="margin-top:0;">${esc(o.product || "Trimmer")}${isZeroLog ? "" : ` (${fmtTaka(o.price)})`}</span>
              ${zoneBadgeMobile}
              ${disc > 0 ? `<span class="badge badge-discount">Disc -${fmtTaka(disc)}</span>` : ""}
            </div>

            ${o.notes ? `<div style="font-size:12px;color:var(--text-muted);background:var(--surface-subtle);padding:6px 9px;border-radius:6px;">${esc(o.notes)}</div>` : ""}

            <div class="order-card-foot">
              <select class="status-select status-${esc(o.status)}" data-inline-status="${esc(o.id)}">
                ${statusOptionsHtml(o.status)}
              </select>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-id="${esc(o.id)}">${isQuickEntry ? "Fill Full" : "Edit"}</button>
                <button type="button" class="btn btn-danger-soft btn-sm" data-delete-id="${esc(o.id)}">Del</button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderAll() {
    renderBrandAndConfig();
    const phoneMap = getPhoneStatsMap();
    const dateOrders = filterByDateRange(state.orders, state.dateRange, state.customStart, state.customEnd);

    const fullOrders = dateOrders.filter((o) => getEntrySource(o) === "full");
    const quickOrders = dateOrders.filter((o) => getEntrySource(o) === "quick");
    $("tabCountAll").textContent = String(dateOrders.length);
    $("tabCountFull").textContent = String(fullOrders.length);
    $("tabCountQuick").textContent = String(quickOrders.length);

    $("viewSourceTabs").querySelectorAll("[data-source-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-source-tab") === state.sourceTab);
    });

    const sourceOrders =
      state.sourceTab === "full" ? fullOrders : state.sourceTab === "quick" ? quickOrders : dateOrders;

    renderKpiStrip(sourceOrders, phoneMap);

    const filtered = filterByCategoryAndSearch(sourceOrders, state.categoryFilter, state.searchQuery, phoneMap);
    renderSummaryStrip(filtered, phoneMap);
    renderOrdersList(filtered, phoneMap);
  }

  // Order CRUD
  function createOrderRecord(data) {
    const nowIso = new Date().toISOString();
    return {
      id: data.id || generateOrderId(),
      entrySource: data.entrySource === "quick" ? "quick" : "full",
      customerName: data.customerName,
      phone: window.OrderAI.normalizePhone(data.phone),
      address: data.address,
      product: data.product || "Hair & Beard Trimmer",
      price: Number(data.price) || 0,
      deliveryZone: data.deliveryZone || (Number(data.deliveryFee) === 60 ? "inside" : "outside"),
      deliveryFee: Number(data.deliveryFee) || 0,
      discount: Number(data.discount) || 0,
      status: data.status || "Pending",
      regularCustomer: Boolean(data.regularCustomer),
      abandonedConverted: Boolean(data.abandonedConverted),
      customerRating: data.customerRating ? Number(data.customerRating) : null,
      notes: data.notes || "",
      orderDate: data.orderDate || nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
      history: [{ from: "Created", to: data.status || "Pending", at: nowIso }]
    };
  }

  function updateOrderStatus(orderId, newStatus) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order || order.status === newStatus) return;
    const prev = order.status;
    const nowIso = new Date().toISOString();
    order.status = newStatus;
    order.updatedAt = nowIso;
    let recoveredNow = false;
    if (prev === "Abandoned" && (newStatus === "Confirmed" || newStatus === "ReadyToShip")) {
      order.abandonedConverted = true;
      recoveredNow = true;
    }
    if (!Array.isArray(order.history)) order.history = [];
    order.history.push({ from: prev, to: newStatus, at: nowIso });

    persistLocalAndQueueSync();
    renderAll();
    showToast(
      recoveredNow
        ? `💎 ${order.customerName}: Abandoned → ${newStatus} (Extra Commission!)`
        : `${order.customerName}: ${prev} → ${newStatus}`,
      "success"
    );
  }

  function deleteOrder(orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    if (!confirm(`Delete order for "${order.customerName}"?`)) return;
    state.orders = state.orders.filter((o) => o.id !== orderId);
    state.deleted[orderId] = Date.now();
    persistLocalAndQueueSync();
    renderAll();
    showToast("Order deleted", "warn");
  }

  // Modal Form Handlers
  function setZoneButtons(zone) {
    $("zoneInsideBtn").classList.toggle("active", zone === "inside");
    $("zoneOutsideBtn").classList.toggle("active", zone === "outside");
  }

  function refreshFormCalculations() {
    const p = Number($("fieldPrice").value) || 0;
    const d = Number($("fieldDelivery").value) || 0;
    const disc = Number($("fieldDiscount").value) || 0;
    $("netTotalValue").textContent = fmtTaka(Math.max(0, p + d - disc));
    $("discountIndicator").textContent = disc > 0 ? `Discount Active (-${fmtTaka(disc)})` : "";
  }

  function checkRepeatCustomerWarning(phoneRaw, ignoreOrderId) {
    const norm = window.OrderAI.normalizePhone(phoneRaw);
    const alertBox = $("repeatCustomerAlert");
    if (!norm || norm.length < 7) {
      alertBox.style.display = "none";
      return;
    }
    const matches = state.orders.filter(
      (o) => o.id !== ignoreOrderId && window.OrderAI.normalizePhone(o.phone) === norm
    );
    if (matches.length > 0) {
      const last = matches[0];
      alertBox.style.display = "block";
      alertBox.innerHTML = `⭐ <strong>Regular / Repeat Customer Detected!</strong> এই নাম্বারে আগে <strong>${matches.length}</strong> টি অর্ডার রয়েছে (শেষ অর্ডার: ${esc(last.customerName)}, স্ট্যাটাস: ${esc(last.status)}). খেয়াল রাখবেন!`;
      if (!ignoreOrderId) {
        state.fieldCustomerType = "regular";
        syncFieldCustomerTypeButtons();
      }
    } else {
      alertBox.style.display = "none";
    }
  }

  function syncFieldStatusButtons() {
    $("fieldStatusGroup").querySelectorAll("[data-field-status]").forEach((btn) => {
      const val = btn.getAttribute("data-field-status");
      btn.className = "seg-btn";
      if (val === state.fieldStatus && STATUS_BTN_CLASSES[val]) {
        btn.classList.add(STATUS_BTN_CLASSES[val]);
      }
    });
  }

  function syncFieldCustomerTypeButtons() {
    $("fieldCustomerTypeGroup").querySelectorAll("[data-field-cust]").forEach((btn) => {
      const val = btn.getAttribute("data-field-cust");
      btn.className = "seg-btn";
      if (val === state.fieldCustomerType) {
        btn.classList.add(val === "regular" ? "active-gold" : "active");
      }
    });
  }

  function syncFieldRatingButtons() {
    $("fieldRatingGroup").querySelectorAll("[data-field-rating]").forEach((btn) => {
      const val = Number(btn.getAttribute("data-field-rating"));
      btn.className = "seg-btn";
      if (val === state.fieldRating && RATING_META[val]) {
        btn.classList.add(RATING_META[val].btnClass);
      }
    });
  }

  // Shared Reusable Template & Voice Helpers (used by both Quick Add and Full Order)
  function renderNumericTemplates(gridId, list, valueKey, activeNum, delAttr, pickAttr, emptyMsg) {
    const grid = $(gridId);
    if (!list.length) {
      grid.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">${esc(emptyMsg)}</span>`;
      return;
    }
    grid.innerHTML = list
      .map((tpl) => {
        const isSelected = Number(tpl[valueKey]) === activeNum;
        return `
          <div class="qa-tpl-chip ${isSelected ? "active" : ""}" ${pickAttr}="${esc(tpl.id)}">
            <span class="qa-tpl-price">${fmtTaka(tpl[valueKey])}</span>
            ${tpl.label ? `<span class="qa-tpl-label">${esc(tpl.label)}</span>` : ""}
            <button type="button" class="qa-tpl-del" ${delAttr}="${esc(tpl.id)}" title="Remove template">✕</button>
          </div>
        `;
      })
      .join("");
  }

  function renderTextTemplates(gridId, list, activeText, delAttr, pickAttr, emptyMsg) {
    const grid = $(gridId);
    const trimmed = String(activeText || "").trim();
    if (!list.length) {
      grid.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">${esc(emptyMsg)}</span>`;
      return;
    }
    grid.innerHTML = list
      .map((tpl) => {
        const isActive = trimmed && trimmed === tpl.text;
        return `
          <div class="qa-note-chip ${isActive ? "active" : ""}" ${pickAttr}="${esc(tpl.id)}">
            <span>${esc(tpl.text)}</span>
            <button type="button" class="qa-tpl-del" ${delAttr}="${esc(tpl.id)}" title="Remove template">✕</button>
          </div>
        `;
      })
      .join("");
  }

  function renderAllOrderModalTemplates() {
    renderTextTemplates(
      "fieldProductTemplatesGrid",
      state.productTemplates,
      $("fieldProduct").value,
      "data-del-field-prod",
      "data-field-prod-id",
      'কোনো প্রোডাক্ট টেম্পলেট নেই। "+ New Product" দিয়ে সেভ করুন।'
    );
    renderNumericTemplates(
      "fieldPriceTemplatesGrid",
      state.priceTemplates,
      "price",
      Number($("fieldPrice").value),
      "data-del-field-price",
      "data-field-price-id",
      'কোনো প্রাইস টেম্পলেট নেই। "+ New Price" দিয়ে সেভ করুন।'
    );
    renderNumericTemplates(
      "fieldDeliveryTemplatesGrid",
      state.deliveryTemplates,
      "amount",
      Number($("fieldDelivery").value),
      "data-del-field-del",
      "data-field-del-id",
      'কোনো ডেলিভারি ফি টেম্পলেট নেই। "+ New Fee" দিয়ে সেভ করুন।'
    );
    renderNumericTemplates(
      "fieldDiscountTemplatesGrid",
      state.discountTemplates,
      "amount",
      Number($("fieldDiscount").value),
      "data-del-field-disc",
      "data-field-disc-id",
      'কোনো ডিসকাউন্ট টেম্পলেট নেই। "+ New Discount" দিয়ে সেভ করুন।'
    );
    renderTextTemplates(
      "fieldNoteTemplatesGrid",
      state.noteTemplates,
      $("fieldNotes").value,
      "data-del-field-note",
      "data-field-note-id",
      'কোনো নোট টেম্পলেট নেই। "+ New Note" দিয়ে সেভ করুন।'
    );
  }

  function openNewOrderModal() {
    stopVoiceDictation();
    $("orderModalTitle").textContent = "Add Full Order";
    $("editOrderId").value = "";
    $("orderForm").reset();
    $("promoteQuickWrap").style.display = "none";
    $("fieldDate").value = toLocalInputDatetime();
    $("fieldProduct").value = state.productTemplates[0]?.text || "";
    $("fieldPrice").value = state.priceTemplates[0]?.price ?? "";
    $("fieldDelivery").value = state.settings.insideDhakaFee || 60;
    $("fieldDiscount").value = 0;
    $("fieldAbandonedBonus").checked = false;
    $("fieldVoiceStatus").textContent = "";
    ["fieldProductTplCreator", "fieldPriceTplCreator", "fieldDeliveryTplCreator", "fieldDiscountTplCreator", "fieldNoteTplCreator"].forEach(
      (id) => $(id).classList.remove("open")
    );
    state.fieldStatus = "Pending";
    state.fieldCustomerType = "new";
    state.fieldRating = 100;
    syncFieldStatusButtons();
    syncFieldCustomerTypeButtons();
    syncFieldRatingButtons();
    setZoneButtons("inside");
    $("repeatCustomerAlert").style.display = "none";
    $("statusHistorySection").style.display = "none";
    renderAllOrderModalTemplates();
    refreshFormCalculations();
    openModal("orderModal");
    setTimeout(() => $("fieldCustomerName").focus(), 60);
  }

  function openEditOrderModal(orderId) {
    stopVoiceDictation();
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    const isQuick = getEntrySource(order) === "quick";
    $("orderModalTitle").textContent = isQuick ? `Complete Quick Log (${order.id})` : `Edit Order (${order.id})`;
    $("editOrderId").value = order.id;
    $("promoteQuickWrap").style.display = isQuick ? "flex" : "none";
    $("fieldPromoteQuick").checked = isQuick;

    $("fieldCustomerName").value = order.customerName || "";
    $("fieldPhone").value = order.phone || "";
    $("fieldAddress").value = order.address || "";
    $("fieldProduct").value = order.product || "";
    $("fieldDate").value = toLocalInputDatetime(order.orderDate || order.createdAt);
    $("fieldPrice").value = order.price ?? 0;
    $("fieldDelivery").value = order.deliveryFee ?? 60;
    $("fieldDiscount").value = order.discount ?? 0;
    $("fieldAbandonedBonus").checked = Boolean(order.abandonedConverted);
    $("fieldVoiceStatus").textContent = "";
    ["fieldProductTplCreator", "fieldPriceTplCreator", "fieldDeliveryTplCreator", "fieldDiscountTplCreator", "fieldNoteTplCreator"].forEach(
      (id) => $(id).classList.remove("open")
    );

    state.fieldStatus = order.status || "Pending";
    state.fieldCustomerType = order.regularCustomer ? "regular" : "new";
    state.fieldRating = Number(order.customerRating) || 100;
    syncFieldStatusButtons();
    syncFieldCustomerTypeButtons();
    syncFieldRatingButtons();
    $("fieldNotes").value = order.notes || "";

    const isInside = order.deliveryZone === "inside" || Number(order.deliveryFee) === 60;
    setZoneButtons(isInside ? "inside" : "outside");
    checkRepeatCustomerWarning(order.phone, order.id);
    renderAllOrderModalTemplates();
    refreshFormCalculations();

    if (Array.isArray(order.history) && order.history.length > 0) {
      $("statusHistorySection").style.display = "block";
      $("statusHistoryList").innerHTML = order.history
        .slice()
        .reverse()
        .map((h) => `<div><strong>${esc(h.from)} → ${esc(h.to)}</strong> &bull; ${esc(fmtDateDisplay(h.at))}</div>`)
        .join("");
    } else {
      $("statusHistorySection").style.display = "none";
    }

    openModal("orderModal");
  }

  function handleSaveOrderForm(e) {
    e.preventDefault();
    stopVoiceDictation();
    const editId = $("editOrderId").value;
    const deliveryFee = Number($("fieldDelivery").value) || 0;
    const deliveryZone = $("zoneInsideBtn").classList.contains("active") ? "inside" : "outside";
    const chosenDate = $("fieldDate").value ? new Date($("fieldDate").value).toISOString() : new Date().toISOString();
    const isCompletedStatus = state.fieldStatus === "Confirmed" || state.fieldStatus === "ReadyToShip";

    const payload = {
      customerName: $("fieldCustomerName").value.trim(),
      phone: window.OrderAI.normalizePhone($("fieldPhone").value),
      address: $("fieldAddress").value.trim(),
      product: $("fieldProduct").value.trim() || "Hair & Beard Trimmer",
      price: Number($("fieldPrice").value) || 0,
      deliveryZone,
      deliveryFee,
      discount: Number($("fieldDiscount").value) || 0,
      status: state.fieldStatus,
      regularCustomer: state.fieldCustomerType === "regular",
      abandonedConverted: Boolean($("fieldAbandonedBonus").checked && isCompletedStatus),
      customerRating: state.fieldRating,
      notes: $("fieldNotes").value.trim(),
      orderDate: chosenDate
    };

    if (editId) {
      const existing = state.orders.find((o) => o.id === editId);
      if (existing) {
        const nowIso = new Date().toISOString();
        if (existing.status === "Abandoned" && isCompletedStatus) {
          payload.abandonedConverted = true;
        }
        if (existing.status !== payload.status) {
          if (!Array.isArray(existing.history)) existing.history = [];
          existing.history.push({ from: existing.status, to: payload.status, at: nowIso });
        }
        if (getEntrySource(existing) === "quick" && $("fieldPromoteQuick").checked) {
          payload.entrySource = "full";
        }
        Object.assign(existing, payload, { updatedAt: nowIso });
        showToast(
          payload.abandonedConverted ? "💎 Order updated (Abandoned Bonus tracked)!" : "Order updated!",
          "success"
        );
      }
    } else {
      payload.entrySource = "full";
      state.orders.unshift(createOrderRecord(payload));
      showToast("New Full Order added!", "success");
    }

    persistLocalAndQueueSync();
    renderAll();
    closeModal("orderModal");
  }

  // Quick Add Dual-Mode, Voice Dictation & Templates
  function syncQuickAddModeTabs(mode) {
    state.qa.mode = mode === "express" ? "express" : "detailed";
    $("qaModeTabs").querySelectorAll("[data-qa-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-qa-mode") === state.qa.mode);
    });
    const isExpress = state.qa.mode === "express";
    $("qaDetailedFields").style.display = isExpress ? "none" : "flex";
    $("qaSaveOrderBtn").textContent = isExpress ? "Save Express Log" : "Save Quick Order";
  }

  function stopVoiceDictation() {
    if (!state.activeVoice) return;
    const { recognition, btnId, statusId } = state.activeVoice;
    state.activeVoice = null;
    if (recognition) {
      try {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    }
    const btn = btnId ? $(btnId) : null;
    const status = statusId ? $(statusId) : null;
    if (btn) {
      btn.classList.remove("recording");
      btn.textContent = "🎤 Speak";
    }
    if (status && status.textContent.startsWith("Listening")) {
      status.textContent = "";
    }
  }

  function toggleVoiceDictation(btnId, statusId, inputId, langSelectId, onUpdate) {
    if (state.activeVoice && state.activeVoice.btnId === btnId) {
      stopVoiceDictation();
      return;
    }
    if (state.activeVoice) stopVoiceDictation();

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const statusEl = $(statusId);
    const noteEl = $(inputId);

    if (!SpeechRec) {
      noteEl.focus();
      statusEl.textContent = "এই ব্রাউজারে সরাসরি ভয়েস-টু-টেক্সট সাপোর্ট নেই — নোট বক্সে ট্যাপ করে রিডমিক কিবোর্ডের 🎤 মাইক ব্যবহার করুন!";
      showToast("Tap inside Note box and use Ridmik Keyboard mic!", "info");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = $(langSelectId).value || "bn-BD";
      rec.interimResults = true;
      rec.continuous = true;

      const baseText = noteEl.value.trim();
      let finalChunk = "";

      rec.onstart = () => {
        state.activeVoice = { recognition: rec, btnId, statusId };
        $(btnId).classList.add("recording");
        $(btnId).textContent = "⏹ Stop";
        statusEl.textContent = `Listening (${rec.lang === "bn-BD" ? "বাংলা" : "English"})... কথা বলুন`;
      };

      rec.onresult = (event) => {
        let interimChunk = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalChunk += (finalChunk ? " " : "") + transcript.trim();
          } else {
            interimChunk += transcript;
          }
        }
        noteEl.value = [baseText, finalChunk, interimChunk.trim()].filter(Boolean).join(" ");
        if (onUpdate) onUpdate();
      };

      rec.onerror = (event) => {
        const errCode = event.error || "unknown";
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          statusEl.textContent = "মাইক্রোফোন পারমিশন নেই — নোট বক্সে ট্যাপ করে রিডমিক কিবোর্ডের 🎤 মাইক ব্যবহার করুন।";
        } else if (errCode !== "aborted") {
          statusEl.textContent = `Voice error (${errCode}) — রিডমিক কিবোর্ডের 🎤 দিয়েও লিখতে পারবেন।`;
        }
        stopVoiceDictation();
      };

      rec.onend = () => {
        if (state.activeVoice && state.activeVoice.recognition === rec) {
          stopVoiceDictation();
          statusEl.textContent = "ভয়েস লেখা শেষ! প্রয়োজনে এডিট বা সেভ করুন।";
        }
      };

      state.activeVoice = { recognition: rec, btnId, statusId };
      rec.start();
    } catch {
      noteEl.focus();
      statusEl.textContent = "নোট বক্সে ট্যাপ করে রিডমিক কিবোর্ডের 🎤 মাইক দিয়ে বলুন।";
      stopVoiceDictation();
    }
  }

  function refreshQuickAddNetPreview() {
    const price = Number($("qaPriceInput").value) || 0;
    const disc = Number($("qaDiscountInput").value) || 0;
    const del =
      state.qa.zone === "inside"
        ? Number(state.settings.insideDhakaFee) || 60
        : Number(state.settings.outsideDhakaFee) || 120;
    $("qaNetPreview").textContent = fmtTaka(Math.max(0, price + del - disc));
  }

  function syncQuickAddRatingButtons() {
    $("qaRatingGroup").querySelectorAll("[data-qa-rating]").forEach((btn) => {
      const val = Number(btn.getAttribute("data-qa-rating"));
      btn.className = "seg-btn";
      if (val === state.qa.rating && RATING_META[val]) {
        btn.classList.add(RATING_META[val].btnClass);
      }
    });
  }

  function renderQuickAddNoteTemplates() {
    const grid = $("qaNoteTemplatesGrid");
    const currentNote = $("qaNoteInput").value.trim();

    if (!state.noteTemplates.length) {
      grid.innerHTML = `<span style="font-size:12px;color:var(--text-muted);">কোনো নোট টেম্পলেট নেই। "+ New Note" দিয়ে সেভ করুন।</span>`;
      return;
    }

    grid.innerHTML = state.noteTemplates
      .map((tpl) => {
        const isActive = currentNote && currentNote === tpl.text;
        return `
          <div class="qa-note-chip ${isActive ? "active" : ""}" data-note-tpl-id="${esc(tpl.id)}">
            <span>${esc(tpl.text)}</span>
            <button type="button" class="qa-tpl-del" data-del-note-tpl="${esc(tpl.id)}" title="Remove note template">✕</button>
          </div>
        `;
      })
      .join("");
  }

  function syncQuickAddStatusButtons() {
    $("qaStatusGroup").querySelectorAll("[data-qa-status]").forEach((btn) => {
      const val = btn.getAttribute("data-qa-status");
      btn.className = "seg-btn";
      if (val === state.qa.status && STATUS_BTN_CLASSES[val]) {
        btn.classList.add(STATUS_BTN_CLASSES[val]);
      }
    });
  }

  function syncQuickAddCustomerButtons() {
    $("qaCustomerTypeGroup").querySelectorAll("[data-qa-cust]").forEach((btn) => {
      const val = btn.getAttribute("data-qa-cust");
      btn.className = "seg-btn";
      if (val === state.qa.customerType) {
        btn.classList.add(val === "regular" ? "active-gold" : "active");
      }
    });
  }

  function syncQuickAddZoneButtons() {
    $("qaZoneGroup").querySelectorAll("[data-qa-zone]").forEach((btn) => {
      const val = btn.getAttribute("data-qa-zone");
      btn.className = "seg-btn";
      if (val === state.qa.zone) btn.classList.add("active");
    });
    refreshQuickAddNetPreview();
  }

  function renderQuickAddTemplates() {
    renderNumericTemplates(
      "qaTemplatesGrid",
      state.priceTemplates,
      "price",
      Number($("qaPriceInput").value) || 0,
      "data-del-tpl",
      "data-tpl-id",
      'No price templates yet. Click "+ New Template" to save one!'
    );
  }

  function renderQuickAddDiscountTemplates() {
    renderNumericTemplates(
      "qaDiscountTemplatesGrid",
      state.discountTemplates,
      "amount",
      Number($("qaDiscountInput").value) || 0,
      "data-del-disc-tpl",
      "data-disc-tpl-id",
      'কোনো ডিসকাউন্ট টেম্পলেট নেই। "+ New Discount" দিয়ে সেভ করুন।'
    );
  }

  function resetQuickAddInputsForNext() {
    $("qaPhoneLast4").value = "";
    $("qaPhoneMatchHint").style.display = "none";
    $("qaVoiceStatus").textContent = "";
    $("qaAiVoiceStatus").textContent = "";
    $("qaAbandonedBonus").checked = false;
    $("qaNoteInput").value = "";
    $("qaAiInput").value = "";
    $("qaPriceInput").value = state.priceTemplates[0]?.price ?? 1000;
    $("qaDiscountInput").value = 0;
    state.qa.status = "Confirmed";
    state.qa.customerType = "new";
    state.qa.rating = 100;
    state.qa.zone = "inside";
    state.qa.selectedLabel = state.priceTemplates[0]?.label || "";
    syncQuickAddStatusButtons();
    syncQuickAddCustomerButtons();
    syncQuickAddRatingButtons();
    syncQuickAddZoneButtons();
    renderQuickAddTemplates();
    renderQuickAddDiscountTemplates();
    renderQuickAddNoteTemplates();
    refreshQuickAddNetPreview();
  }

  function openQuickAddModal() {
    stopVoiceDictation();
    $("quickAddForm").reset();
    $("qaTplCreator").classList.remove("open");
    $("qaDiscountTplCreator").classList.remove("open");
    $("qaNoteTplCreator").classList.remove("open");
    resetQuickAddInputsForNext();
    syncQuickAddModeTabs(state.qa.mode);

    openModal("quickAddModal");
    setTimeout(() => $("qaPhoneLast4").focus(), 60);
  }

  function renderBgAiQueueUi() {
    const count = state.bgAiJobs;
    const badge = $("aiQueueBadge");
    const qaPill = $("qaBgQueuePill");
    const banner = $("globalAiQueueBanner");
    if (count > 0) {
      const shortTxt = `⏳ ${count} AI processing`;
      badge.textContent = shortTxt;
      badge.style.display = "inline-flex";
      qaPill.textContent = shortTxt;
      qaPill.style.display = "inline-flex";
      banner.innerHTML = `<span>⚡ <strong>${count}টি অর্ডার</strong> ব্যাকএন্ডে AI প্রসেস করছে — লোডিংয়ের জন্য অপেক্ষা না করেই নতুন অর্ডার দিতে থাকুন!</span><span style="font-size:11.5px;opacity:0.85;">হয়ে গেলেই লিস্টে অটো যোগ হবে</span>`;
      banner.style.display = "flex";
    } else {
      badge.style.display = "none";
      qaPill.style.display = "none";
      banner.style.display = "none";
    }
  }

  function prepareBgParsedOrders(orders, job) {
    return orders.map((item) => {
      if (job.source !== "quick") {
        const cleanDigits = window.OrderAI.normalizeDigits(item.phone).replace(/\D/g, "");
        const looksQuickOnly = cleanDigits.length === 4 && (!item.address || item.address === "Address pending");
        return {
          ...item,
          entrySource: looksQuickOnly ? "quick" : "full"
        };
      }

      const cleanDigits = window.OrderAI.normalizeDigits(item.phone).replace(/\D/g, "");
      const last4 = cleanDigits.length >= 4 ? cleanDigits.slice(-4) : "";
      const isExpressZero = job.quickMode === "express" && Number(item.price) === 0;
      const resolvedStatus = item.status || job.fallbackStatus || "Confirmed";
      const hasDefaultPending = resolvedStatus === "Pending" && !/\b(pending|পেন্ডিং)\b/i.test(job.text);
      const finalStatus = hasDefaultPending ? (job.fallbackStatus || "Confirmed") : resolvedStatus;

      return {
        ...item,
        entrySource: "quick",
        customerName:
          item.customerName && item.customerName !== "Unknown Customer"
            ? item.customerName
            : last4
              ? `Customer ••${last4}`
              : "Quick AI Customer",
        phone: last4 && cleanDigits.length === 4 ? `****${last4}` : item.phone || (last4 ? `****${last4}` : ""),
        address: isExpressZero
          ? "Express Log"
          : item.address && item.address !== "Address pending"
            ? item.address
            : (item.deliveryZone === "outside" ? "Outside Dhaka" : "Inside Dhaka"),
        product: isExpressZero && item.product === "Hair & Beard Trimmer" ? "Express Note" : item.product,
        deliveryZone: isExpressZero ? "unspecified" : item.deliveryZone,
        deliveryFee: isExpressZero ? 0 : item.deliveryFee,
        status: finalStatus,
        regularCustomer: Boolean(item.regularCustomer || job.fallbackCustomerType === "regular"),
        abandonedConverted: Boolean((item.abandonedConverted || job.fallbackBonus) && finalStatus === "Confirmed"),
        customerRating: isExpressZero ? null : (item.customerRating ?? job.fallbackRating ?? 100),
        notes: item.notes || job.text.slice(0, 120)
      };
    });
  }

  function enqueueBackgroundAiTask(job) {
    state.bgAiJobs += 1;
    renderBgAiQueueUi();

    (async () => {
      try {
        const aiMode = job.source === "quick"
          ? (job.quickMode === "express" ? "quick_express" : "quick_detailed")
          : "full";
        const { orders, engine } = await window.OrderAI.parseOrders(job.text, state.settings, {
          mode: aiMode,
          isQuick: job.source === "quick",
          defaultStatus: job.source === "quick" ? (job.fallbackStatus || "Confirmed") : "Pending",
          defaultZone: job.source === "quick" ? (job.fallbackZone || "inside") : null,
          insideFee: state.settings.insideDhakaFee || 60,
          outsideFee: state.settings.outsideDhakaFee || 120
        });
        const prepared = prepareBgParsedOrders(orders, job);
        if (prepared.length > 0) {
          commitParsedOrders(prepared, true);
          const tag = job.source === "quick" ? "Quick AI" : "AI Queue";
          showToast(`✅ ${tag}: ${prepared.length} order(s) saved via ${engine}`, "success");
        } else {
          showToast("AI could not detect an order in that input.", "warn");
        }
      } catch (err) {
        showToast(`Background AI error: ${err.message}`, "error");
      } finally {
        state.bgAiJobs = Math.max(0, state.bgAiJobs - 1);
        renderBgAiQueueUi();
        renderBrandAndConfig();
      }
    })();
  }

  function submitQuickAdd(keepOpen = false) {
    stopVoiceDictation();
    const aiText = $("qaAiInput").value.trim();

    if (aiText) {
      const snapshotJob = {
        text: aiText,
        source: "quick",
        quickMode: state.qa.mode,
        fallbackStatus: state.qa.status,
        fallbackZone: state.qa.zone,
        fallbackRating: state.qa.rating,
        fallbackCustomerType: state.qa.customerType,
        fallbackBonus: $("qaAbandonedBonus").checked
      };
      resetQuickAddInputsForNext();
      if (keepOpen) {
        setTimeout(() => $("qaAiInput").focus(), 40);
      } else {
        closeModal("quickAddModal");
      }
      enqueueBackgroundAiTask(snapshotJob);
      showToast("⚡ ব্যাকএন্ডে AI প্রসেস শুরু হয়েছে — পরের অর্ডার দিন!", "info");
      return;
    }

    const rawDigits = window.OrderAI.normalizeDigits($("qaPhoneLast4").value).replace(/\D/g, "");
    if (rawDigits.length !== 4) {
      showToast("শেষ ৪ ডিজিট দিন অথবা নিচের AI বক্সে মুখে বলুন!", "warn");
      $("qaPhoneLast4").focus();
      return;
    }

    const noteRaw = $("qaNoteInput").value.trim();
    const bonusChecked = $("qaAbandonedBonus").checked && state.qa.status === "Confirmed";

    if (state.qa.mode === "express") {
      const expressRecord = createOrderRecord({
        entrySource: "quick",
        customerName: `Customer ••${rawDigits}`,
        phone: `****${rawDigits}`,
        address: "Express Log",
        product: "Express Note",
        price: 0,
        deliveryZone: "unspecified",
        deliveryFee: 0,
        discount: 0,
        status: state.qa.status,
        regularCustomer: false,
        abandonedConverted: bonusChecked,
        customerRating: null,
        notes: noteRaw || "Express Quick Add"
      });

      state.orders.unshift(expressRecord);
      persistLocalAndQueueSync();
      renderAll();
      if (keepOpen) {
        resetQuickAddInputsForNext();
        setTimeout(() => $("qaPhoneLast4").focus(), 40);
      } else {
        closeModal("quickAddModal");
      }
      showToast(
        bonusChecked
          ? `💎 Express Abandoned Recovery (••${rawDigits}) saved!`
          : `Express log (••${rawDigits}) saved as ${state.qa.status}!`,
        "success"
      );
      return;
    }

    const price = Number($("qaPriceInput").value);
    if ($("qaPriceInput").value === "" || Number.isNaN(price) || price < 0) {
      showToast("Enter a valid price!", "warn");
      $("qaPriceInput").focus();
      return;
    }

    const discount = Math.max(0, Number($("qaDiscountInput").value) || 0);
    const noteText = noteRaw || "Quick Add";

    const isInside = state.qa.zone === "inside";
    const delFee = isInside
      ? Number(state.settings.insideDhakaFee) || 60
      : Number(state.settings.outsideDhakaFee) || 120;

    const tplLabel = state.qa.selectedLabel && !["Standard", "Pro", "Combo"].includes(state.qa.selectedLabel)
      ? state.qa.selectedLabel
      : "Hair & Beard Trimmer";

    const record = createOrderRecord({
      entrySource: "quick",
      customerName: `Customer ••${rawDigits}`,
      phone: `****${rawDigits}`,
      address: isInside ? "Inside Dhaka" : "Outside Dhaka",
      product: tplLabel,
      price,
      deliveryZone: state.qa.zone,
      deliveryFee: delFee,
      discount,
      status: state.qa.status,
      regularCustomer: state.qa.customerType === "regular",
      abandonedConverted: bonusChecked,
      customerRating: state.qa.rating,
      notes: noteText
    });

    state.orders.unshift(record);
    persistLocalAndQueueSync();
    renderAll();
    if (keepOpen) {
      resetQuickAddInputsForNext();
      setTimeout(() => $("qaPhoneLast4").focus(), 40);
    } else {
      closeModal("quickAddModal");
    }
    showToast(
      bonusChecked
        ? `💎 Quick order (••${rawDigits}) saved with Abandoned Bonus!`
        : `Quick order (••${rawDigits}) saved as ${state.qa.status}!`,
      "success"
    );
  }

  function handleQuickAddSubmit(e) {
    e.preventDefault();
    submitQuickAdd(false);
  }

  // AI Quick Entry Handlers
  function renderAiPreview(parsedList, engineLabel) {
    const box = $("aiPreviewBox");
    state.aiPreviewOrders = parsedList;
    if (!parsedList.length) {
      box.style.display = "none";
      return;
    }

    const phoneMap = getPhoneStatsMap();
    box.style.display = "flex";
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="font-size:12.5px;font-weight:700;color:var(--emerald);">
          Extracted ${parsedList.length} Order(s) via ${esc(engineLabel)}
        </div>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn-ghost btn-sm" id="aiDiscardPreviewBtn">Discard</button>
          <button type="button" class="btn btn-primary btn-sm" id="aiSaveAllBtn">Save ${parsedList.length} Order(s)</button>
        </div>
      </div>
      ${parsedList
        .map((item, idx) => {
          const repeat = isRepeatOrRegular(item, phoneMap);
          const net = calcNet(item);
          return `
            <div class="ai-preview-item" data-preview-idx="${idx}">
              <div>
                <div style="font-weight:700;">${esc(item.customerName)} ${repeat.isReg ? `<span class="badge badge-regular">★ Regular</span>` : ""}</div>
                <div style="font-size:12px;color:var(--primary);">${esc(item.phone || "No Phone")}</div>
              </div>
              <div style="font-size:12px;color:var(--text-secondary);">
                <div>${esc(item.address)}</div>
                <div style="color:var(--text-muted);">${esc(item.product)}</div>
              </div>
              <div>
                <div style="font-weight:700;">Net: ${fmtTaka(net)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">Price ${fmtTaka(item.price)} + Del ${fmtTaka(item.deliveryFee)}${item.discount > 0 ? ` - Disc ${fmtTaka(item.discount)}` : ""}</div>
              </div>
              <div>
                <span class="status-select status-${esc(item.status)}" style="display:inline-flex;align-items:center;padding:2px 10px;">${esc(item.status)}</span>
              </div>
            </div>
          `;
        })
        .join("")}
    `;

    $("aiDiscardPreviewBtn").addEventListener("click", () => {
      state.aiPreviewOrders = [];
      box.style.display = "none";
    });

    $("aiSaveAllBtn").addEventListener("click", () => {
      commitParsedOrders(state.aiPreviewOrders);
      box.style.display = "none";
      $("aiPasteInput").value = "";
      state.aiPreviewOrders = [];
    });
  }

  function commitParsedOrders(list, silentToast = false) {
    const phoneMap = getPhoneStatsMap();
    let count = 0;
    for (const item of list) {
      const repeat = isRepeatOrRegular(item, phoneMap);
      const record = createOrderRecord({
        ...item,
        regularCustomer: Boolean(item.regularCustomer || repeat.isReg)
      });
      state.orders.unshift(record);
      count++;
    }
    persistLocalAndQueueSync();
    renderAll();
    if (!silentToast) showToast(`Added ${count} order(s)!`, "success");
  }

  async function handleAiExtract(forcePreview = false) {
    stopVoiceDictation();
    const text = $("aiPasteInput").value.trim();
    if (!text) {
      showToast("বক্সে অর্ডারের তথ্য লিখুন বা 🎤 Speak দিয়ে বলুন!", "warn");
      $("aiPasteInput").focus();
      return;
    }

    if (!forcePreview && $("aiAutoAddCheck").checked) {
      $("aiPasteInput").value = "";
      $("aiVoiceStatus").textContent = "";
      $("aiPreviewBox").style.display = "none";
      state.aiPreviewOrders = [];
      enqueueBackgroundAiTask({ text, source: "ai" });
      showToast("⚡ ব্যাকএন্ডে AI কাজ শুরু হয়েছে — পরের অর্ডার দিন!", "info");
      $("aiPasteInput").focus();
      return;
    }

    const btn = $("aiPreviewBtn");
    btn.disabled = true;
    btn.textContent = "Previewing...";

    try {
      const { orders, engine } = await window.OrderAI.parseOrders(text, state.settings, {
        insideFee: state.settings.insideDhakaFee || 60,
        outsideFee: state.settings.outsideDhakaFee || 120
      });
      renderAiPreview(orders, engine);
    } catch (err) {
      showToast(`Extraction failed: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Preview";
    }
  }

  // PDF Summary Preview & Scaling
  function renderPdfModalPreview() {
    const rangeOrders = filterByDateRange(state.orders, state.pdfRange);
    const agentName = $("pdfAgentNameInput").value.trim() || state.settings.agentName || "Sales Executive";
    const { pageCount, html } = window.OrderPDF.buildReportPagesHtml(rangeOrders, state.pdfRange, agentName);

    $("pdfPageBadge").innerHTML = `Page layout: <strong>${pageCount} A4 Page${pageCount > 1 ? "s" : ""}</strong> &bull; (${rangeOrders.length} orders in range)`;
    const stage = $("pdfPreviewStage");
    stage.innerHTML = html;

    // Fit preview nicely on Google Pixel / smaller viewports
    const availableW = Math.max(260, stage.clientWidth - 20);
    const scale = Math.min(1, availableW / 794);
    stage.querySelectorAll(".pdf-page").forEach((pageEl) => {
      if (scale < 0.99) {
        pageEl.style.transform = `scale(${scale})`;
        pageEl.style.marginBottom = `-${Math.round(1122 * (1 - scale))}px`;
      } else {
        pageEl.style.transform = "none";
        pageEl.style.marginBottom = "0";
      }
    });
  }

  // Settings Modal Handlers
  function toggleSyncFieldsVisibility() {
    const mode = $("setSyncMode").value;
    $("syncTokenRow").style.display = mode === "local" ? "none" : "flex";
    $("syncActionRow").style.display = mode === "local" ? "none" : "flex";
    $("syncGistRow").style.display = mode === "gist" ? "flex" : "none";
    $("syncRepoRow").style.display = mode === "repo" ? "flex" : "none";
    $("syncPathRow").style.display = mode === "repo" ? "flex" : "none";
  }

  function openSettingsModal() {
    $("setAgentName").value = state.settings.agentName || "";
    $("setAppTitle").value = state.settings.appTitle || "OrderFlow Desk";
    $("setGeminiKey").value = state.settings.geminiKey || "";
    $("setGeminiKey2").value = state.settings.geminiKey2 || "";
    $("setGeminiKey3").value = state.settings.geminiKey3 || "";
    $("setGeminiKey4").value = state.settings.geminiKey4 || "";
    $("setGeminiModel").value = state.settings.geminiModel || "gemini-3.8-flash";
    $("setSyncMode").value = state.settings.syncMode || "local";
    $("setGithubToken").value = state.settings.githubToken || "";
    $("setGistId").value = state.settings.gistId || "";
    $("setGithubRepo").value = state.settings.githubRepo || "";
    $("setGithubPath").value = state.settings.githubPath || "data/orders.json";
    $("geminiTestResult").textContent = "";
    toggleSyncFieldsVisibility();
    openModal("settingsModal");
  }

  function readSettingsForm() {
    return {
      ...state.settings,
      agentName: $("setAgentName").value.trim() || "Sales Executive",
      appTitle: $("setAppTitle").value.trim() || "OrderFlow Desk",
      geminiKey: $("setGeminiKey").value.trim(),
      geminiKey2: $("setGeminiKey2").value.trim(),
      geminiKey3: $("setGeminiKey3").value.trim(),
      geminiKey4: $("setGeminiKey4").value.trim(),
      geminiModel: $("setGeminiModel").value,
      syncMode: $("setSyncMode").value,
      githubToken: $("setGithubToken").value.trim(),
      gistId: $("setGistId").value.trim(),
      githubRepo: $("setGithubRepo").value.trim(),
      githubPath: $("setGithubPath").value.trim() || "data/orders.json"
    };
  }

  // Demo Data Seeder for Testing
  function loadSampleData() {
    const now = Date.now();
    const h = 3600 * 1000;
    const d = 24 * h;

    const samples = [
      {
        customerName: "Md. Shakib Hasan",
        phone: "01711223344",
        address: "House 14, Road 6, Mirpur 10, Dhaka",
        product: "Vintage T9 Hair & Beard Trimmer",
        price: 1150,
        deliveryZone: "inside",
        deliveryFee: 60,
        discount: 100,
        status: "Confirmed",
        regularCustomer: true,
        customerRating: 100,
        notes: "Regular buyer, requested blade oil included",
        orderDate: new Date(now - 2 * h).toISOString()
      },
      {
        customerName: "Tanvir Ahmed",
        phone: "01819556677",
        address: "Agrabad C/A, Chattogram",
        product: "Kemei KM-1986 Pro Trimmer",
        price: 1850,
        deliveryZone: "outside",
        deliveryFee: 120,
        discount: 0,
        status: "ReadyToShip",
        regularCustomer: false,
        customerRating: 75,
        notes: "Confirmed for Steadfast courier",
        orderDate: new Date(now - 4 * h).toISOString()
      },
      {
        customerName: "Nafis Rahman",
        phone: "01912345678",
        address: "Sector 11, Uttara, Dhaka",
        product: "VGR V-071 Rechargeable Trimmer",
        price: 1450,
        deliveryZone: "inside",
        deliveryFee: 60,
        discount: 50,
        status: "FollowUp",
        regularCustomer: false,
        customerRating: 50,
        notes: "Asked to call back after 8 PM",
        orderDate: new Date(now - 5 * h).toISOString()
      },
      {
        customerName: "Rashedul Islam",
        phone: "01677889900",
        address: "Zindabazar, Sylhet",
        product: "Hair & Beard Trimmer",
        price: 990,
        deliveryZone: "outside",
        deliveryFee: 120,
        discount: 0,
        status: "Abandoned",
        regularCustomer: false,
        customerRating: 50,
        notes: "Half-filled checkout form — needs follow-up or cut",
        orderDate: new Date(now - 1 * d).toISOString()
      },
      {
        customerName: "Md. Shakib Hasan",
        phone: "01711223344",
        address: "Mirpur 10, Dhaka",
        product: "Kemei KM-2299 Zero Gap Trimmer",
        price: 1350,
        deliveryZone: "inside",
        deliveryFee: 60,
        discount: 100,
        status: "ReadyToShip",
        regularCustomer: true,
        customerRating: 100,
        notes: "Repeat order for brother",
        orderDate: new Date(now - 4 * d).toISOString()
      },
      {
        customerName: "Sajjad Hossain",
        phone: "01555112233",
        address: "Shaheb Bazar, Rajshahi",
        product: "3-in-1 Nose & Beard Shaver",
        price: 890,
        deliveryZone: "outside",
        deliveryFee: 120,
        discount: 0,
        status: "Cancelled",
        regularCustomer: false,
        customerRating: 25,
        notes: "Customer cancelled after confirmation due to travel",
        orderDate: new Date(now - 3 * d).toISOString()
      },
      {
        customerName: "Ariful Islam",
        phone: "01722334455",
        address: "Dhanmondi 27, Dhaka",
        product: "Philips Style Beard Trimmer Kit",
        price: 2100,
        deliveryZone: "inside",
        deliveryFee: 60,
        discount: 150,
        status: "Confirmed",
        regularCustomer: false,
        customerRating: 75,
        notes: "Discount approved for combo",
        orderDate: new Date(now - 16 * d).toISOString()
      },
      {
        customerName: "Kamrul Hasan",
        phone: "01888990011",
        address: "Kandirpar, Cumilla",
        product: "Vintage T9 Hair & Beard Trimmer",
        price: 1150,
        deliveryZone: "outside",
        deliveryFee: 120,
        discount: 0,
        status: "Pending",
        regularCustomer: false,
        customerRating: 75,
        notes: "New incoming order",
        orderDate: new Date(now - 42 * d).toISOString()
      }
    ];

    for (const s of samples) {
      state.orders.push(createOrderRecord(s));
    }
    persistLocalAndQueueSync();
    renderAll();
    showToast(`Loaded ${samples.length} sample trimmer orders!`, "success");
  }

  // Theme
  function initTheme() {
    const saved = localStorage.getItem(window.OrderSync.KEYS.THEME) || "light";
    document.documentElement.setAttribute("data-theme", saved);
  }

  function toggleTheme() {
    const curr = document.documentElement.getAttribute("data-theme") || "light";
    const next = curr === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(window.OrderSync.KEYS.THEME, next);
  }

  // Event Binding
  function bindEvents() {
    // Modal close buttons & backdrop click
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close")));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) {
          if (bd.id === "quickAddModal" || bd.id === "orderModal") stopVoiceDictation();
          bd.classList.remove("open");
        }
      });
    });

    // Topbar
    $("securityPill").addEventListener("click", openSecurityModal);
    $("lockNowBtn").addEventListener("click", () => lockWorkspace(false));
    $("themeToggleBtn").addEventListener("click", toggleTheme);
    $("openSettingsBtn").addEventListener("click", openSettingsModal);
    $("syncStatusPill").addEventListener("click", openSettingsModal);
    $("syncNowBtn").addEventListener("click", () => runCloudSync(false));
    $("officeWipeBtn").addEventListener("click", () => openModal("wipeModal"));

    // Activity tracking for Inactivity Auto-Lock + Double-Esc Panic Lock
    let lastActivityTick = 0;
    const onUserActivity = () => {
      const now = Date.now();
      if (now - lastActivityTick > 4000) {
        lastActivityTick = now;
        resetAutoLockTimer();
      }
    };
    ["click", "keydown", "touchstart", "input"].forEach((evt) => {
      document.addEventListener(evt, onUserActivity, { passive: true });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !document.body.classList.contains("vault-locked")) {
        const now = Date.now();
        if (now - state.lastEscAt < 650 && state.passphrase) {
          state.lastEscAt = 0;
          lockWorkspace(false);
        } else {
          state.lastEscAt = now;
        }
      }
    });

    // Lock Screen Events
    $("lockModeTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lock-tab]");
      if (!btn) return;
      switchLockTab(btn.getAttribute("data-lock-tab"));
    });

    $("lockUnlockForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pass = $("lockPasskeyInput").value;
      const errEl = $("lockErrorMsg");
      const btn = $("lockUnlockSubmitBtn");
      errEl.textContent = "";
      btn.disabled = true;
      btn.textContent = "Decrypting...";

      try {
        let payload = null;
        if (state.inMemoryLockedEnvelope) {
          payload = await window.OrderSecurity.decryptJson(state.inMemoryLockedEnvelope, pass);
          applyUnlockedPayload(payload, pass, state.sessionOnly);
        } else if (window.OrderSync.hasLocalVault()) {
          payload = await window.OrderSync.unlockEncryptedLocalVault(pass);
          const meta = window.OrderSync.loadVaultMeta();
          state.autoLockMinutes = meta.autoLockMinutes;
          applyUnlockedPayload(payload, pass, !meta.rememberOnDevice);
        } else {
          throw new Error("No local vault found. Use 'Office PC Login' tab.");
        }

        $("lockPasskeyInput").value = "";
        if (state.settings.syncMode !== "local" && state.settings.githubToken) {
          runCloudSync(true);
        }
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = "Unlock Workspace";
      }
    });

    $("lockOfficeForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = $("lockSetupCodeInput").value.trim();
      const pass = $("lockOfficePasskeyInput").value;
      const sessionOnly = $("lockOfficeSessionOnly").checked;
      const errEl = $("lockOfficeErrorMsg");
      const btn = $("lockOfficeSubmitBtn");
      errEl.textContent = "";
      btn.disabled = true;
      btn.textContent = "Connecting...";

      try {
        const bundle = await window.OrderSecurity.decryptSetupCode(code, pass);
        const restoredSettings = { ...window.OrderSync.loadSettings(), ...bundle };
        const meta = window.OrderSync.loadVaultMeta();
        state.autoLockMinutes = meta.autoLockMinutes;
        if (!sessionOnly) {
          window.OrderSync.saveVaultMeta({ ...meta, rememberOnDevice: true });
        }

        applyUnlockedPayload(
          {
            orders: [],
            deleted: {},
            priceTemplates: window.OrderSync.loadPriceTemplates(),
            discountTemplates: window.OrderSync.loadDiscountTemplates(),
            deliveryTemplates: window.OrderSync.loadDeliveryTemplates(),
            productTemplates: window.OrderSync.loadProductTemplates(),
            noteTemplates: window.OrderSync.loadNoteTemplates(),
            settings: restoredSettings
          },
          pass,
          sessionOnly
        );

        $("lockSetupCodeInput").value = "";
        $("lockOfficePasskeyInput").value = "";
        if (state.settings.syncMode !== "local" && state.settings.githubToken) {
          await runCloudSync(false);
        }
        showToast(
          sessionOnly
            ? "Connected in Office PC Session-Only Mode (Zero disk save)!"
            : "Connected & encrypted on this device!",
          "success"
        );
      } catch (err) {
        errEl.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = "Connect & Decrypt";
      }
    });

    $("lockResetDeviceBtn").addEventListener("click", () => {
      if (!confirm("Wipe the encrypted vault stored on THIS browser/device? Your GitHub cloud vault stays untouched.")) return;
      window.OrderSync.wipeLocalBrowser();
      state.passphrase = "";
      state.inMemoryLockedEnvelope = null;
      state.orders = [];
      state.deleted = {};
      state.priceTemplates = window.OrderSync.loadPriceTemplates();
      state.discountTemplates = window.OrderSync.loadDiscountTemplates();
      state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
      state.productTemplates = window.OrderSync.loadProductTemplates();
      state.noteTemplates = window.OrderSync.loadNoteTemplates();
      state.settings = window.OrderSync.loadSettings();
      hideLockScreen();
      renderAll();
      showToast("Device vault cleared!", "warn");
    });

    // Security Modal Events
    $("secSaveVaultBtn").addEventListener("click", async () => {
      const p1 = $("secNewPasskey").value;
      const p2 = $("secConfirmPasskey").value;
      const deviceMode = $("secDeviceMode").value;
      const autoMins = Number($("secAutoLockMins").value) || 0;

      let activePass = state.passphrase;
      if (p1 || p2) {
        if (p1.length < 4) {
          showToast("Master Passkey must be at least 4 characters!", "warn");
          return;
        }
        if (p1 !== p2) {
          showToast("Passkeys do not match!", "error");
          return;
        }
        activePass = p1;
      }

      if (!activePass) {
        showToast("Enter a Master Passkey first!", "warn");
        $("secNewPasskey").focus();
        return;
      }

      const btn = $("secSaveVaultBtn");
      btn.disabled = true;
      btn.textContent = "Encrypting...";
      try {
        state.passphrase = activePass;
        state.sessionOnly = deviceMode === "office";
        state.autoLockMinutes = autoMins;
        window.OrderSync.saveVaultMeta({
          autoLockMinutes: autoMins,
          rememberOnDevice: !state.sessionOnly
        });

        if (state.sessionOnly) {
          window.OrderSync.clearPlaintextKeys();
          localStorage.removeItem(window.OrderSync.KEYS.VAULT);
        } else {
          await window.OrderSync.saveEncryptedLocalVault(buildVaultSnapshot(), state.passphrase);
        }

        if (state.settings.syncMode !== "local" && state.settings.githubToken) {
          await runCloudSync(true);
        }

        renderBrandAndConfig();
        resetAutoLockTimer();
        closeModal("securityModal");
        showToast(
          state.sessionOnly
            ? "E2E Encryption active (Office PC Session-Only mode)!"
            : "Vault encrypted with AES-256-GCM!",
          "success"
        );
      } catch (err) {
        showToast(`Security update failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Enable / Update Vault Encryption";
      }
    });

    $("secLockFromModalBtn").addEventListener("click", () => {
      closeModal("securityModal");
      lockWorkspace(false);
    });

    $("secGenerateSetupBtn").addEventListener("click", async () => {
      if (!state.passphrase) {
        showToast("Set & save your Master Passkey first!", "warn");
        $("secNewPasskey").focus();
        return;
      }
      const bundle = {
        syncMode: state.settings.syncMode,
        githubToken: state.settings.githubToken,
        gistId: state.settings.gistId,
        githubRepo: state.settings.githubRepo,
        githubPath: state.settings.githubPath,
        geminiKey: state.settings.geminiKey,
        geminiKey2: state.settings.geminiKey2,
        geminiKey3: state.settings.geminiKey3,
        geminiKey4: state.settings.geminiKey4,
        geminiModel: state.settings.geminiModel,
        agentName: state.settings.agentName,
        appTitle: state.settings.appTitle
      };
      try {
        const code = await window.OrderSecurity.encryptSetupCode(bundle, state.passphrase);
        $("secSetupKeyBox").value = code;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code).catch(() => {});
        }
        showToast("Encrypted Setup Key generated & copied! Keep it private.", "success");
      } catch (err) {
        showToast(`Failed to generate key: ${err.message}`, "error");
      }
    });

    $("secImportSetupBtn").addEventListener("click", async () => {
      const code = $("secSetupKeyBox").value.trim();
      const pass = $("secImportPasskey").value || state.passphrase;
      if (!code) {
        showToast("Paste an OFV1... Setup Key first!", "warn");
        return;
      }
      if (!pass) {
        showToast("Enter the Passkey for this Setup Key!", "warn");
        $("secImportPasskey").focus();
        return;
      }
      const btn = $("secImportSetupBtn");
      btn.disabled = true;
      btn.textContent = "Importing...";
      try {
        const bundle = await window.OrderSecurity.decryptSetupCode(code, pass);
        state.passphrase = pass;
        state.sessionOnly = $("secDeviceMode").value === "office";
        state.settings = { ...state.settings, ...bundle };
        persistLocalAndQueueSync();
        closeModal("securityModal");
        renderAll();
        if (state.settings.syncMode !== "local" && state.settings.githubToken) {
          await runCloudSync(false);
        }
        showToast("Setup Key imported & synced!", "success");
      } catch (err) {
        showToast(`Import failed: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Import & Sync";
      }
    });

    // Wipe PC Modal
    $("wipeOnlyBtn").addEventListener("click", () => {
      window.OrderSync.wipeLocalBrowser();
      clearTimeout(state.autoLockTimer);
      clearTimeout(state.syncTimer);
      state.passphrase = "";
      state.inMemoryLockedEnvelope = null;
      state.sessionOnly = false;
      state.orders = [];
      state.deleted = {};
      state.priceTemplates = window.OrderSync.loadPriceTemplates();
      state.discountTemplates = window.OrderSync.loadDiscountTemplates();
      state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
      state.productTemplates = window.OrderSync.loadProductTemplates();
      state.noteTemplates = window.OrderSync.loadNoteTemplates();
      state.settings = window.OrderSync.loadSettings();
      closeModal("wipeModal");
      renderAll();
      showToast("Local browser data, vault & keys wiped cleanly!", "success");
    });

    $("syncAndWipeBtn").addEventListener("click", async () => {
      const btn = $("syncAndWipeBtn");
      btn.disabled = true;
      btn.textContent = "Syncing...";
      try {
        if (state.settings.syncMode !== "local" && state.settings.githubToken) {
          if (!state.passphrase) {
            throw new Error("Unlock/Set Master Passkey before syncing encrypted data.");
          }
          await window.OrderSync.syncBidirectional(
            state.settings,
            state.orders,
            state.deleted,
            state.priceTemplates,
            state.noteTemplates,
            state.passphrase,
            false,
            state.discountTemplates,
            {
              deliveryTemplates: state.deliveryTemplates,
              productTemplates: state.productTemplates
            }
          );
        }
        window.OrderSync.wipeLocalBrowser();
        clearTimeout(state.autoLockTimer);
        clearTimeout(state.syncTimer);
        state.passphrase = "";
        state.inMemoryLockedEnvelope = null;
        state.sessionOnly = false;
        state.orders = [];
        state.deleted = {};
        state.priceTemplates = window.OrderSync.loadPriceTemplates();
        state.discountTemplates = window.OrderSync.loadDiscountTemplates();
        state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
        state.productTemplates = window.OrderSync.loadProductTemplates();
        state.noteTemplates = window.OrderSync.loadNoteTemplates();
        state.settings = window.OrderSync.loadSettings();
        closeModal("wipeModal");
        renderAll();
        showToast("Synced encrypted vault to GitHub & wiped PC cleanly!", "success");
      } catch (err) {
        showToast(`Sync failed before wipe: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Sync to GitHub & Wipe PC";
      }
    });

    // View Source Tabs (All Orders / Full Orders / Quick Logs)
    $("viewSourceTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-source-tab]");
      if (!btn) return;
      state.sourceTab = btn.getAttribute("data-source-tab");
      renderAll();
    });

    // KPI Cards Click (Event Delegation)
    $("kpiStrip").addEventListener("click", (e) => {
      const card = e.target.closest("[data-kpi-filter]");
      if (!card) return;
      state.categoryFilter = card.getAttribute("data-kpi-filter");
      $("categoryFilterSelect").value = state.categoryFilter;
      renderAll();
    });

    // Toolbar Filters
    $("dateRangeSelect").addEventListener("change", (e) => {
      state.dateRange = e.target.value;
      $("customDateRow").classList.toggle("visible", state.dateRange === "custom");
      renderAll();
    });

    $("applyCustomDateBtn").addEventListener("click", () => {
      state.customStart = $("customStartDate").value;
      state.customEnd = $("customEndDate").value;
      renderAll();
    });

    $("categoryFilterSelect").addEventListener("change", (e) => {
      state.categoryFilter = e.target.value;
      renderAll();
    });

    const runSearch = () => {
      state.searchQuery = $("searchInput").value.trim();
      renderAll();
    };

    $("searchInput").addEventListener("input", runSearch);
    $("searchInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runSearch();
      }
    });
    $("searchBtn").addEventListener("click", runSearch);

    $("resetFiltersBtn").addEventListener("click", () => {
      state.dateRange = "all";
      state.categoryFilter = "all";
      state.searchQuery = "";
      $("dateRangeSelect").value = "all";
      $("categoryFilterSelect").value = "all";
      $("searchInput").value = "";
      $("customDateRow").classList.remove("visible");
      renderAll();
    });

    // Add / Edit Order Triggers
    $("openQuickAddBtn").addEventListener("click", openQuickAddModal);
    $("emptyQuickAddBtn").addEventListener("click", openQuickAddModal);
    $("mobileQuickAddBtn").addEventListener("click", openQuickAddModal);
    $("openNewOrderBtn").addEventListener("click", openNewOrderModal);
    $("emptyAddBtn").addEventListener("click", openNewOrderModal);
    $("mobileAddBtn").addEventListener("click", openNewOrderModal);
    $("loadSampleBtn").addEventListener("click", loadSampleData);

    // Quick Add Modal Events
    $("qaModeTabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qa-mode]");
      if (!btn) return;
      syncQuickAddModeTabs(btn.getAttribute("data-qa-mode"));
    });

    $("qaVoiceBtn").addEventListener("click", () => {
      toggleVoiceDictation("qaVoiceBtn", "qaVoiceStatus", "qaNoteInput", "qaVoiceLangSelect", renderQuickAddNoteTemplates);
    });

    $("qaAiVoiceBtn").addEventListener("click", () => {
      toggleVoiceDictation("qaAiVoiceBtn", "qaAiVoiceStatus", "qaAiInput", "qaAiVoiceLangSelect");
    });

    $("qaAiClearBtn").addEventListener("click", () => {
      stopVoiceDictation();
      $("qaAiInput").value = "";
      $("qaAiVoiceStatus").textContent = "";
      $("qaAiInput").focus();
    });

    $("qaSaveAndNextBtn").addEventListener("click", () => submitQuickAdd(true));

    $("qaNoteClearBtn").addEventListener("click", () => {
      stopVoiceDictation();
      $("qaNoteInput").value = "";
      $("qaVoiceStatus").textContent = "";
      renderQuickAddNoteTemplates();
      $("qaNoteInput").focus();
    });

    $("qaPhoneLast4").addEventListener("input", (e) => {
      const clean = window.OrderAI.normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 4);
      e.target.value = clean;
      const hint = $("qaPhoneMatchHint");
      if (clean.length === 4) {
        const matched = state.orders.filter((o) =>
          window.OrderAI.normalizePhone(o.phone).endsWith(clean)
        );
        if (matched.length > 0) {
          hint.style.display = "block";
          hint.innerHTML = `⭐ এই শেষ ৪ ডিজিটে (${esc(clean)}) আগে <strong>${matched.length}</strong> টি অর্ডার পাওয়া গেছে (${esc(matched[0].customerName)})`;
        } else {
          hint.style.display = "none";
        }
      } else {
        hint.style.display = "none";
      }
    });

    $("qaStatusGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qa-status]");
      if (!btn) return;
      state.qa.status = btn.getAttribute("data-qa-status");
      if (state.qa.status !== "Confirmed") $("qaAbandonedBonus").checked = false;
      syncQuickAddStatusButtons();
    });

    $("qaAbandonedBonus").addEventListener("change", (e) => {
      if (e.target.checked) {
        state.qa.status = "Confirmed";
        syncQuickAddStatusButtons();
      }
    });

    $("qaCustomerTypeGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qa-cust]");
      if (!btn) return;
      state.qa.customerType = btn.getAttribute("data-qa-cust");
      syncQuickAddCustomerButtons();
    });

    $("qaRatingGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qa-rating]");
      if (!btn) return;
      state.qa.rating = Number(btn.getAttribute("data-qa-rating"));
      syncQuickAddRatingButtons();
    });

    $("qaZoneGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qa-zone]");
      if (!btn) return;
      state.qa.zone = btn.getAttribute("data-qa-zone");
      syncQuickAddZoneButtons();
    });

    $("qaTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-tpl]");
      if (delBtn) {
        e.stopPropagation();
        const delId = delBtn.getAttribute("data-del-tpl");
        state.priceTemplates = state.priceTemplates.filter((t) => t.id !== delId);
        persistLocalAndQueueSync();
        renderQuickAddTemplates();
        showToast("Price template removed", "warn");
        return;
      }
      const chip = e.target.closest("[data-tpl-id]");
      if (!chip) return;
      const tpl = state.priceTemplates.find((t) => t.id === chip.getAttribute("data-tpl-id"));
      if (!tpl) return;
      $("qaPriceInput").value = tpl.price;
      state.qa.selectedLabel = tpl.label || "";
      renderQuickAddTemplates();
      refreshQuickAddNetPreview();
    });

    $("qaPriceInput").addEventListener("input", () => {
      state.qa.selectedLabel = "";
      renderQuickAddTemplates();
      refreshQuickAddNetPreview();
    });

    $("qaDiscountInput").addEventListener("input", () => {
      renderQuickAddDiscountTemplates();
      refreshQuickAddNetPreview();
    });

    $("qaDiscountTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-disc-tpl]");
      if (delBtn) {
        e.stopPropagation();
        const delId = delBtn.getAttribute("data-del-disc-tpl");
        state.discountTemplates = state.discountTemplates.filter((t) => t.id !== delId);
        persistLocalAndQueueSync();
        renderQuickAddDiscountTemplates();
        showToast("Discount template removed", "warn");
        return;
      }
      const chip = e.target.closest("[data-disc-tpl-id]");
      if (!chip) return;
      const tpl = state.discountTemplates.find((t) => t.id === chip.getAttribute("data-disc-tpl-id"));
      if (!tpl) return;
      $("qaDiscountInput").value = tpl.amount;
      renderQuickAddDiscountTemplates();
      refreshQuickAddNetPreview();
    });

    $("qaToggleDiscountTplBtn").addEventListener("click", () => {
      const box = $("qaDiscountTplCreator");
      box.classList.toggle("open");
      if (box.classList.contains("open")) {
        $("qaNewDiscountAmount").focus();
      }
    });

    $("qaSaveDiscountTplBtn").addEventListener("click", () => {
      const rawVal = $("qaNewDiscountAmount").value;
      const amt = Number(rawVal);
      const lbl = $("qaNewDiscountLabel").value.trim();
      if (rawVal === "" || Number.isNaN(amt) || amt < 0) {
        showToast("Enter a valid discount amount!", "warn");
        $("qaNewDiscountAmount").focus();
        return;
      }
      const newTpl = {
        id: `dt-${Date.now().toString(36)}`,
        amount: Math.round(amt),
        label: lbl
      };
      state.discountTemplates.push(newTpl);
      $("qaDiscountInput").value = newTpl.amount;
      $("qaNewDiscountAmount").value = "";
      $("qaNewDiscountLabel").value = "";
      $("qaDiscountTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderQuickAddDiscountTemplates();
      refreshQuickAddNetPreview();
      showToast(`Saved discount template ${fmtTaka(newTpl.amount)}!`, "success");
    });

    $("qaToggleTemplateBtn").addEventListener("click", () => {
      const box = $("qaTplCreator");
      box.classList.toggle("open");
      if (box.classList.contains("open")) {
        $("qaNewTplPrice").focus();
      }
    });

    $("qaSaveTplBtn").addEventListener("click", () => {
      const p = Number($("qaNewTplPrice").value);
      const lbl = $("qaNewTplLabel").value.trim();
      if (!p || p <= 0) {
        showToast("Enter a valid template price!", "warn");
        $("qaNewTplPrice").focus();
        return;
      }
      const newTpl = {
        id: `tpl-${Date.now().toString(36)}`,
        price: Math.round(p),
        label: lbl
      };
      state.priceTemplates.push(newTpl);
      $("qaPriceInput").value = newTpl.price;
      state.qa.selectedLabel = newTpl.label;
      $("qaNewTplPrice").value = "";
      $("qaNewTplLabel").value = "";
      $("qaTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderQuickAddTemplates();
      refreshQuickAddNetPreview();
      showToast(`Saved template ${fmtTaka(newTpl.price)}!`, "success");
    });

    $("qaNoteTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-note-tpl]");
      if (delBtn) {
        e.stopPropagation();
        const delId = delBtn.getAttribute("data-del-note-tpl");
        state.noteTemplates = state.noteTemplates.filter((t) => t.id !== delId);
        persistLocalAndQueueSync();
        renderQuickAddNoteTemplates();
        showToast("Note template removed", "warn");
        return;
      }
      const chip = e.target.closest("[data-note-tpl-id]");
      if (!chip) return;
      const tpl = state.noteTemplates.find((t) => t.id === chip.getAttribute("data-note-tpl-id"));
      if (!tpl) return;
      $("qaNoteInput").value = tpl.text;
      renderQuickAddNoteTemplates();
    });

    $("qaNoteInput").addEventListener("input", renderQuickAddNoteTemplates);

    $("qaToggleNoteTplBtn").addEventListener("click", () => {
      const box = $("qaNoteTplCreator");
      box.classList.toggle("open");
      if (box.classList.contains("open")) {
        $("qaNewNoteTplText").focus();
      }
    });

    $("qaSaveNoteTplBtn").addEventListener("click", () => {
      const txt = $("qaNewNoteTplText").value.trim();
      if (!txt) {
        showToast("Enter a note template text first!", "warn");
        $("qaNewNoteTplText").focus();
        return;
      }
      const newNoteTpl = {
        id: `nt-${Date.now().toString(36)}`,
        text: txt
      };
      state.noteTemplates.push(newNoteTpl);
      $("qaNoteInput").value = txt;
      $("qaNewNoteTplText").value = "";
      $("qaNoteTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderQuickAddNoteTemplates();
      showToast("Saved note template!", "success");
    });

    $("quickAddForm").addEventListener("submit", handleQuickAddSubmit);

    // Table & Mobile Card Delegation (Inline Status, Edit, Delete)
    const handleListClick = (e) => {
      const editBtn = e.target.closest("[data-edit-id]");
      if (editBtn) {
        openEditOrderModal(editBtn.getAttribute("data-edit-id"));
        return;
      }
      const delBtn = e.target.closest("[data-delete-id]");
      if (delBtn) {
        deleteOrder(delBtn.getAttribute("data-delete-id"));
      }
    };

    const handleStatusChange = (e) => {
      const sel = e.target.closest("[data-inline-status]");
      if (!sel) return;
      updateOrderStatus(sel.getAttribute("data-inline-status"), sel.value);
    };

    $("ordersTableBody").addEventListener("click", handleListClick);
    $("ordersTableBody").addEventListener("change", handleStatusChange);
    $("mobileCards").addEventListener("click", handleListClick);
    $("mobileCards").addEventListener("change", handleStatusChange);

    // Order Form Modal
    $("zoneInsideBtn").addEventListener("click", () => {
      setZoneButtons("inside");
      $("fieldDelivery").value = state.settings.insideDhakaFee || 60;
      renderAllOrderModalTemplates();
      refreshFormCalculations();
    });

    $("zoneOutsideBtn").addEventListener("click", () => {
      setZoneButtons("outside");
      $("fieldDelivery").value = state.settings.outsideDhakaFee || 120;
      renderAllOrderModalTemplates();
      refreshFormCalculations();
    });

    $("fieldDateNowBtn").addEventListener("click", () => {
      $("fieldDate").value = toLocalInputDatetime();
      showToast("Date set to current time", "info");
    });

    ["fieldPrice", "fieldDelivery", "fieldDiscount", "fieldProduct", "fieldNotes"].forEach((id) => {
      $(id).addEventListener("input", () => {
        if (id === "fieldDelivery") {
          const v = Number($("fieldDelivery").value);
          if (v === 60) setZoneButtons("inside");
          else if (v === 120) setZoneButtons("outside");
        }
        renderAllOrderModalTemplates();
        refreshFormCalculations();
      });
    });

    $("fieldPhone").addEventListener("input", (e) => {
      checkRepeatCustomerWarning(e.target.value, $("editOrderId").value);
    });

    $("fieldStatusGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-field-status]");
      if (!btn) return;
      state.fieldStatus = btn.getAttribute("data-field-status");
      if (state.fieldStatus !== "Confirmed" && state.fieldStatus !== "ReadyToShip") {
        $("fieldAbandonedBonus").checked = false;
      }
      syncFieldStatusButtons();
    });

    $("fieldCustomerTypeGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-field-cust]");
      if (!btn) return;
      state.fieldCustomerType = btn.getAttribute("data-field-cust");
      syncFieldCustomerTypeButtons();
    });

    $("fieldAbandonedBonus").addEventListener("change", (e) => {
      if (e.target.checked && state.fieldStatus !== "Confirmed" && state.fieldStatus !== "ReadyToShip") {
        state.fieldStatus = "Confirmed";
        syncFieldStatusButtons();
      }
    });

    $("fieldRatingGroup").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-field-rating]");
      if (!btn) return;
      state.fieldRating = Number(btn.getAttribute("data-field-rating"));
      syncFieldRatingButtons();
    });

    // Full Order Modal Template Pickers & Creators
    $("fieldProductTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-field-prod]");
      if (delBtn) {
        e.stopPropagation();
        state.productTemplates = state.productTemplates.filter((t) => t.id !== delBtn.getAttribute("data-del-field-prod"));
        persistLocalAndQueueSync();
        renderAllOrderModalTemplates();
        return;
      }
      const chip = e.target.closest("[data-field-prod-id]");
      if (!chip) return;
      const tpl = state.productTemplates.find((t) => t.id === chip.getAttribute("data-field-prod-id"));
      if (tpl) {
        $("fieldProduct").value = tpl.text;
        renderAllOrderModalTemplates();
      }
    });

    $("fieldToggleProductTplBtn").addEventListener("click", () => {
      $("fieldProductTplCreator").classList.toggle("open");
      if ($("fieldProductTplCreator").classList.contains("open")) $("fieldNewProductText").focus();
    });

    $("fieldSaveProductTplBtn").addEventListener("click", () => {
      const txt = $("fieldNewProductText").value.trim();
      if (!txt) return showToast("Enter a product name first!", "warn");
      state.productTemplates.push({ id: `prod-${Date.now().toString(36)}`, text: txt });
      $("fieldProduct").value = txt;
      $("fieldNewProductText").value = "";
      $("fieldProductTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderAllOrderModalTemplates();
      showToast("Product template saved!", "success");
    });

    $("fieldPriceTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-field-price]");
      if (delBtn) {
        e.stopPropagation();
        state.priceTemplates = state.priceTemplates.filter((t) => t.id !== delBtn.getAttribute("data-del-field-price"));
        persistLocalAndQueueSync();
        renderAllOrderModalTemplates();
        return;
      }
      const chip = e.target.closest("[data-field-price-id]");
      if (!chip) return;
      const tpl = state.priceTemplates.find((t) => t.id === chip.getAttribute("data-field-price-id"));
      if (tpl) {
        $("fieldPrice").value = tpl.price;
        renderAllOrderModalTemplates();
        refreshFormCalculations();
      }
    });

    $("fieldTogglePriceTplBtn").addEventListener("click", () => {
      $("fieldPriceTplCreator").classList.toggle("open");
      if ($("fieldPriceTplCreator").classList.contains("open")) $("fieldNewPriceAmount").focus();
    });

    $("fieldSavePriceTplBtn").addEventListener("click", () => {
      const p = Number($("fieldNewPriceAmount").value);
      const lbl = $("fieldNewPriceLabel").value.trim();
      if (!p || p <= 0) return showToast("Enter a valid price!", "warn");
      state.priceTemplates.push({ id: `tpl-${Date.now().toString(36)}`, price: Math.round(p), label: lbl });
      $("fieldPrice").value = Math.round(p);
      $("fieldNewPriceAmount").value = "";
      $("fieldNewPriceLabel").value = "";
      $("fieldPriceTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderAllOrderModalTemplates();
      refreshFormCalculations();
      showToast("Price template saved!", "success");
    });

    $("fieldDeliveryTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-field-del]");
      if (delBtn) {
        e.stopPropagation();
        state.deliveryTemplates = state.deliveryTemplates.filter((t) => t.id !== delBtn.getAttribute("data-del-field-del"));
        persistLocalAndQueueSync();
        renderAllOrderModalTemplates();
        return;
      }
      const chip = e.target.closest("[data-field-del-id]");
      if (!chip) return;
      const tpl = state.deliveryTemplates.find((t) => t.id === chip.getAttribute("data-field-del-id"));
      if (tpl) {
        $("fieldDelivery").value = tpl.amount;
        if (tpl.amount === 60) setZoneButtons("inside");
        else if (tpl.amount === 120) setZoneButtons("outside");
        renderAllOrderModalTemplates();
        refreshFormCalculations();
      }
    });

    $("fieldToggleDeliveryTplBtn").addEventListener("click", () => {
      $("fieldDeliveryTplCreator").classList.toggle("open");
      if ($("fieldDeliveryTplCreator").classList.contains("open")) $("fieldNewDeliveryAmount").focus();
    });

    $("fieldSaveDeliveryTplBtn").addEventListener("click", () => {
      const raw = $("fieldNewDeliveryAmount").value;
      const amt = Number(raw);
      const lbl = $("fieldNewDeliveryLabel").value.trim();
      if (raw === "" || Number.isNaN(amt) || amt < 0) return showToast("Enter a valid fee!", "warn");
      state.deliveryTemplates.push({ id: `del-${Date.now().toString(36)}`, amount: Math.round(amt), label: lbl });
      $("fieldDelivery").value = Math.round(amt);
      $("fieldNewDeliveryAmount").value = "";
      $("fieldNewDeliveryLabel").value = "";
      $("fieldDeliveryTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderAllOrderModalTemplates();
      refreshFormCalculations();
      showToast("Delivery fee template saved!", "success");
    });

    $("fieldDiscountTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-field-disc]");
      if (delBtn) {
        e.stopPropagation();
        state.discountTemplates = state.discountTemplates.filter((t) => t.id !== delBtn.getAttribute("data-del-field-disc"));
        persistLocalAndQueueSync();
        renderAllOrderModalTemplates();
        return;
      }
      const chip = e.target.closest("[data-field-disc-id]");
      if (!chip) return;
      const tpl = state.discountTemplates.find((t) => t.id === chip.getAttribute("data-field-disc-id"));
      if (tpl) {
        $("fieldDiscount").value = tpl.amount;
        renderAllOrderModalTemplates();
        refreshFormCalculations();
      }
    });

    $("fieldToggleDiscountTplBtn").addEventListener("click", () => {
      $("fieldDiscountTplCreator").classList.toggle("open");
      if ($("fieldDiscountTplCreator").classList.contains("open")) $("fieldNewDiscountAmount").focus();
    });

    $("fieldSaveDiscountTplBtn").addEventListener("click", () => {
      const raw = $("fieldNewDiscountAmount").value;
      const amt = Number(raw);
      const lbl = $("fieldNewDiscountLabel").value.trim();
      if (raw === "" || Number.isNaN(amt) || amt < 0) return showToast("Enter a valid discount!", "warn");
      state.discountTemplates.push({ id: `dt-${Date.now().toString(36)}`, amount: Math.round(amt), label: lbl });
      $("fieldDiscount").value = Math.round(amt);
      $("fieldNewDiscountAmount").value = "";
      $("fieldNewDiscountLabel").value = "";
      $("fieldDiscountTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderAllOrderModalTemplates();
      refreshFormCalculations();
      showToast("Discount template saved!", "success");
    });

    $("fieldNoteTemplatesGrid").addEventListener("click", (e) => {
      const delBtn = e.target.closest("[data-del-field-note]");
      if (delBtn) {
        e.stopPropagation();
        state.noteTemplates = state.noteTemplates.filter((t) => t.id !== delBtn.getAttribute("data-del-field-note"));
        persistLocalAndQueueSync();
        renderAllOrderModalTemplates();
        return;
      }
      const chip = e.target.closest("[data-field-note-id]");
      if (!chip) return;
      const tpl = state.noteTemplates.find((t) => t.id === chip.getAttribute("data-field-note-id"));
      if (tpl) {
        $("fieldNotes").value = tpl.text;
        renderAllOrderModalTemplates();
      }
    });

    $("fieldToggleNoteTplBtn").addEventListener("click", () => {
      $("fieldNoteTplCreator").classList.toggle("open");
      if ($("fieldNoteTplCreator").classList.contains("open")) $("fieldNewNoteTplText").focus();
    });

    $("fieldSaveNoteTplBtn").addEventListener("click", () => {
      const txt = $("fieldNewNoteTplText").value.trim();
      if (!txt) return showToast("Enter a note template first!", "warn");
      state.noteTemplates.push({ id: `nt-${Date.now().toString(36)}`, text: txt });
      $("fieldNotes").value = txt;
      $("fieldNewNoteTplText").value = "";
      $("fieldNoteTplCreator").classList.remove("open");
      persistLocalAndQueueSync();
      renderAllOrderModalTemplates();
      showToast("Note template saved!", "success");
    });

    $("fieldVoiceBtn").addEventListener("click", () => {
      toggleVoiceDictation("fieldVoiceBtn", "fieldVoiceStatus", "fieldNotes", "fieldVoiceLangSelect", renderAllOrderModalTemplates);
    });

    $("orderForm").addEventListener("submit", handleSaveOrderForm);

    // AI Panel
    $("aiHeaderToggle").addEventListener("click", () => {
      const body = $("aiBody");
      const collapsed = body.classList.toggle("collapsed");
      $("aiCollapseBtn").textContent = collapsed ? "Expand" : "Collapse";
    });

    $("mobileAiBtn").addEventListener("click", () => {
      $("aiBody").classList.remove("collapsed");
      $("aiCollapseBtn").textContent = "Collapse";
      $("aiPanel").scrollIntoView({ behavior: "smooth" });
      setTimeout(() => $("aiPasteInput").focus(), 200);
    });

    $("fillDemoTextBtn").addEventListener("click", () => {
      $("aiPasteInput").value =
        "Mehedi Hasan\nHouse 22, Road 9, Dhanmondi, Dhaka\n01755667788\n1250\n60\n100\nConfirmed\nVintage T9 Trimmer - Regular customer";
    });

    $("aiVoiceBtn").addEventListener("click", () => {
      toggleVoiceDictation("aiVoiceBtn", "aiVoiceStatus", "aiPasteInput", "aiVoiceLangSelect");
    });

    $("aiClearBtn").addEventListener("click", () => {
      stopVoiceDictation();
      $("aiPasteInput").value = "";
      $("aiVoiceStatus").textContent = "";
      $("aiPreviewBox").style.display = "none";
      state.aiPreviewOrders = [];
    });

    $("aiPreviewBtn").addEventListener("click", () => handleAiExtract(true));
    $("aiParseBtn").addEventListener("click", () => handleAiExtract(false));

    // PDF Modal
    const openPdf = () => {
      $("pdfAgentNameInput").value = state.settings.agentName || "";
      openModal("pdfModal");
      setTimeout(renderPdfModalPreview, 30);
    };
    $("openPdfModalBtn").addEventListener("click", openPdf);
    $("mobilePdfBtn").addEventListener("click", openPdf);

    $("pdfRangeButtons").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-range]");
      if (!btn) return;
      state.pdfRange = btn.getAttribute("data-range");
      $("pdfRangeButtons").querySelectorAll(".pdf-range-btn").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderPdfModalPreview();
    });

    $("pdfAgentNameInput").addEventListener("input", renderPdfModalPreview);

    $("downloadPdfBtn").addEventListener("click", async () => {
      const btn = $("downloadPdfBtn");
      btn.disabled = true;
      btn.textContent = "Building PDF...";
      try {
        await window.OrderPDF.downloadPdf($("pdfPreviewStage"), state.pdfRange);
        showToast("PDF downloaded!", "success");
      } catch (err) {
        showToast(`PDF error: ${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Download PDF File";
      }
    });

    $("printPdfBtn").addEventListener("click", () => {
      window.OrderPDF.printReport($("pdfPreviewStage").innerHTML);
    });

    // Settings Modal Controls
    $("setSyncMode").addEventListener("change", toggleSyncFieldsVisibility);

    $("testGeminiBtn").addEventListener("click", async () => {
      const tempSettings = readSettingsForm();
      const out = $("geminiTestResult");
      out.style.color = "var(--text-muted)";
      out.textContent = "Testing configured Gemini accounts...";
      try {
        const res = await window.OrderAI.testAllConnections(tempSettings);
        out.style.color = res.okCount > 0 ? "var(--emerald)" : "var(--rose)";
        const summary = res.results
          .map((r) => (r.ok ? `${r.label}: OK (${r.modelUsed})` : `${r.label}: Failed (${r.error})`))
          .join(" • ");
        out.textContent = summary;
        const firstOk = res.results.find((r) => r.ok);
        if (firstOk) $("setGeminiModel").value = firstOk.modelUsed;
      } catch (err) {
        out.style.color = "var(--rose)";
        out.textContent = `Error: ${err.message}`;
      }
    });

    $("createGistBtn").addEventListener("click", async () => {
      const token = $("setGithubToken").value.trim();
      if (!token) {
        showToast("Paste your GitHub Token first!", "warn");
        return;
      }
      if (!state.passphrase) {
        showToast("Set a Master Passkey in 🛡️ Security before creating a cloud vault!", "warn");
        openSecurityModal();
        return;
      }
      const btn = $("createGistBtn");
      btn.disabled = true;
      btn.textContent = "Creating...";
      try {
        const gistId = await window.OrderSync.createSecretGist(
          token,
          state.orders,
          state.deleted,
          state.priceTemplates,
          state.noteTemplates,
          state.passphrase,
          state.discountTemplates,
          { deliveryTemplates: state.deliveryTemplates, productTemplates: state.productTemplates }
        );
        $("setGistId").value = gistId;
        showToast(`Encrypted Secret Gist created! ID: ${gistId}`, "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "+ Auto-Create Secret Gist";
      }
    });

    $("pullGithubBtn").addEventListener("click", async () => {
      const tempSettings = readSettingsForm();
      try {
        const remote = await window.OrderSync.pullRemote(tempSettings, state.passphrase);
        const merged = window.OrderSync.mergeDatasets(state.orders, state.deleted, remote.orders, remote.deleted);
        state.orders = merged.orders;
        state.deleted = merged.deleted;
        if (Array.isArray(remote.priceTemplates)) state.priceTemplates = remote.priceTemplates;
        if (Array.isArray(remote.discountTemplates)) state.discountTemplates = remote.discountTemplates;
        if (Array.isArray(remote.deliveryTemplates)) state.deliveryTemplates = remote.deliveryTemplates;
        if (Array.isArray(remote.productTemplates)) state.productTemplates = remote.productTemplates;
        if (Array.isArray(remote.noteTemplates)) state.noteTemplates = remote.noteTemplates;
        persistLocalAndQueueSync();
        renderAll();
        showToast(`Pulled & decrypted (${state.orders.length} total orders)!`, "success");
      } catch (err) {
        showToast(`Pull failed: ${err.message}`, "error");
      }
    });

    $("pushGithubBtn").addEventListener("click", async () => {
      const tempSettings = readSettingsForm();
      if (!state.passphrase) {
        showToast("Set a Master Passkey in 🛡️ Security before pushing to GitHub!", "warn");
        openSecurityModal();
        return;
      }
      try {
        await window.OrderSync.pushRemote(
          tempSettings,
          state.orders,
          state.deleted,
          state.priceTemplates,
          state.noteTemplates,
          state.passphrase,
          state.discountTemplates,
          { deliveryTemplates: state.deliveryTemplates, productTemplates: state.productTemplates }
        );
        showToast("Pushed E2E encrypted orders to GitHub!", "success");
      } catch (err) {
        showToast(`Push failed: ${err.message}`, "error");
      }
    });

    $("saveSettingsBtn").addEventListener("click", () => {
      window.OrderAI.clearKeyCooldowns();
      const nextSettings = readSettingsForm();
      if (nextSettings.syncMode !== "local" && nextSettings.githubToken && !state.passphrase) {
        state.settings = nextSettings;
        persistLocalAndQueueSync();
        closeModal("settingsModal");
        renderAll();
        showToast("Settings saved. Now set a Master Passkey to enable encrypted GitHub Sync!", "warn");
        openSecurityModal();
        return;
      }
      state.settings = nextSettings;
      persistLocalAndQueueSync();
      closeModal("settingsModal");
      renderAll();
      showToast("Settings saved!", "success");
      if (state.settings.syncMode !== "local" && state.settings.githubToken && state.passphrase) {
        runCloudSync(false);
      }
    });

    $("exportEncryptedBtn").addEventListener("click", async () => {
      if (!state.passphrase) {
        showToast("Set a Master Passkey in 🛡️ Security to export an encrypted vault!", "warn");
        openSecurityModal();
        return;
      }
      try {
        const envelope = await window.OrderSecurity.encryptJson(
          {
            schemaVersion: 2,
            exportedAt: new Date().toISOString(),
            orders: state.orders,
            priceTemplates: state.priceTemplates,
            discountTemplates: state.discountTemplates,
            deliveryTemplates: state.deliveryTemplates,
            productTemplates: state.productTemplates,
            noteTemplates: state.noteTemplates
          },
          state.passphrase
        );
        const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `workspace-vault-${new Date().toISOString().slice(0, 10)}.ofvault`;
        a.click();
        URL.revokeObjectURL(url);
        showToast("Encrypted vault file exported!", "success");
      } catch (err) {
        showToast(`Export failed: ${err.message}`, "error");
      }
    });

    $("exportJsonBtn").addEventListener("click", () => {
      const payload = {
        orders: state.orders,
        priceTemplates: state.priceTemplates,
        discountTemplates: state.discountTemplates,
        deliveryTemplates: state.deliveryTemplates,
        productTemplates: state.productTemplates,
        noteTemplates: state.noteTemplates,
        exportedAt: new Date().toISOString()
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json"
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `orderflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    $("importJsonInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          let parsed = JSON.parse(String(reader.result || "{}"));
          if (window.OrderSecurity && window.OrderSecurity.isEncryptedEnvelope(parsed)) {
            const pass = state.passphrase || window.prompt("Enter Master Passkey for this encrypted backup:");
            if (!pass) return;
            parsed = await window.OrderSecurity.decryptJson(parsed, pass);
          }
          const importedList = Array.isArray(parsed) ? parsed : parsed.orders;
          if (!Array.isArray(importedList)) throw new Error("Invalid backup format");
          const merged = window.OrderSync.mergeDatasets(state.orders, state.deleted, importedList, {});
          state.orders = merged.orders;
          if (Array.isArray(parsed.priceTemplates)) state.priceTemplates = parsed.priceTemplates;
          if (Array.isArray(parsed.discountTemplates)) state.discountTemplates = parsed.discountTemplates;
          if (Array.isArray(parsed.deliveryTemplates)) state.deliveryTemplates = parsed.deliveryTemplates;
          if (Array.isArray(parsed.productTemplates)) state.productTemplates = parsed.productTemplates;
          if (Array.isArray(parsed.noteTemplates)) state.noteTemplates = parsed.noteTemplates;
          persistLocalAndQueueSync();
          renderAll();
          showToast(`Imported ${importedList.length} records!`, "success");
        } catch (err) {
          showToast(`Import failed: ${err.message}`, "error");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    $("settingsLoadSampleBtn").addEventListener("click", () => {
      closeModal("settingsModal");
      loadSampleData();
    });

    $("clearAllOrdersBtn").addEventListener("click", () => {
      if (!confirm("Delete ALL orders from this tracker?")) return;
      for (const o of state.orders) state.deleted[o.id] = Date.now();
      state.orders = [];
      persistLocalAndQueueSync();
      renderAll();
      closeModal("settingsModal");
      showToast("All orders deleted.", "warn");
    });

    window.addEventListener("resize", () => {
      if ($("pdfModal").classList.contains("open")) renderPdfModalPreview();
    });
  }

  // Boot
  function init() {
    initTheme();
    const meta = window.OrderSync.loadVaultMeta();
    state.autoLockMinutes = meta.autoLockMinutes;
    bindEvents();

    if (window.OrderSync.hasLocalVault()) {
      // Encrypted vault exists: stay completely hidden & locked until Master Passkey decrypts it
      state.priceTemplates = window.OrderSync.loadPriceTemplates();
      state.discountTemplates = window.OrderSync.loadDiscountTemplates();
      state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
      state.productTemplates = window.OrderSync.loadProductTemplates();
      state.noteTemplates = window.OrderSync.loadNoteTemplates();
      showLockScreen("unlock");
      updateSecurityIndicator();
      return;
    }

    state.orders = window.OrderSync.loadOrders();
    state.deleted = window.OrderSync.loadDeletedMap();
    state.priceTemplates = window.OrderSync.loadPriceTemplates();
    state.discountTemplates = window.OrderSync.loadDiscountTemplates();
    state.deliveryTemplates = window.OrderSync.loadDeliveryTemplates();
    state.productTemplates = window.OrderSync.loadProductTemplates();
    state.noteTemplates = window.OrderSync.loadNoteTemplates();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
