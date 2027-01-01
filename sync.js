// Storage & GitHub Cross-Device Sync Engine
window.OrderSync = (() => {
  const KEYS = {
    ORDERS: "orderflow_orders_v1",
    DELETED: "orderflow_deleted_v1",
    PRICE_TEMPLATES: "orderflow_price_templates_v1",
    DISCOUNT_TEMPLATES: "orderflow_discount_templates_v1",
    DELIVERY_TEMPLATES: "orderflow_delivery_templates_v1",
    PRODUCT_TEMPLATES: "orderflow_product_templates_v1",
    NOTE_TEMPLATES: "orderflow_note_templates_v1",
    SETTINGS: "orderflow_settings_v1",
    VAULT: "orderflow_vault_v1",
    VAULT_META: "orderflow_vault_meta_v1",
    THEME: "orderflow_theme_v1"
  };

  const PLAINTEXT_KEYS = [
    KEYS.ORDERS,
    KEYS.DELETED,
    KEYS.PRICE_TEMPLATES,
    KEYS.DISCOUNT_TEMPLATES,
    KEYS.DELIVERY_TEMPLATES,
    KEYS.PRODUCT_TEMPLATES,
    KEYS.NOTE_TEMPLATES,
    KEYS.SETTINGS
  ];

  const DEFAULT_PRICE_TEMPLATES = [
    { id: "tpl-1000", price: 1000, label: "Standard" },
    { id: "tpl-1250", price: 1250, label: "Pro" },
    { id: "tpl-1500", price: 1500, label: "Combo" }
  ];

  const DEFAULT_DISCOUNT_TEMPLATES = [
    { id: "dt-0", amount: 0, label: "No Disc" },
    { id: "dt-50", amount: 50, label: "Standard" },
    { id: "dt-100", amount: 100, label: "Regular" },
    { id: "dt-150", amount: 150, label: "Combo" }
  ];

  const DEFAULT_DELIVERY_TEMPLATES = [
    { id: "del-60", amount: 60, label: "Inside Dhaka" },
    { id: "del-120", amount: 120, label: "Outside Dhaka" },
    { id: "del-0", amount: 0, label: "Free Delivery" }
  ];

  const DEFAULT_PRODUCT_TEMPLATES = [
    { id: "prod-t9", text: "Vintage T9 Hair & Beard Trimmer" },
    { id: "prod-1986", text: "Kemei KM-1986 Pro Trimmer" },
    { id: "prod-v071", text: "VGR V-071 Rechargeable Trimmer" },
    { id: "prod-2299", text: "Kemei KM-2299 Zero Gap Trimmer" }
  ];

  const DEFAULT_NOTE_TEMPLATES = [
    { id: "nt-confirm-disc", text: "ডিসকাউন্ট দিয়ে কনফার্ম করা হয়েছে" },
    { id: "nt-followup-price", text: "ফলোআপ: দাম বেশি বলেছে" },
    { id: "nt-followup-later", text: "ফলোআপ: পরে কল দিতে বলেছে" },
    { id: "nt-cancel-unreachable", text: "ক্যানসেল: ফোনে পাওয়া যায়নি / বন্ধ" },
    { id: "nt-cancel-other", text: "ক্যানসেল: অন্য জায়গা থেকে কিনেছে" }
  ];

  function getDefaults() {
    const cfg = window.APP_CONFIG || {};
    return {
      appTitle: cfg.APP_TITLE || "OrderFlow Desk",
      agentName: cfg.AGENT_NAME || "Sales Executive",
      geminiKey: cfg.GEMINI_API_KEY || "",
      geminiKey2: cfg.GEMINI_API_KEY_2 || "",
      geminiKey3: cfg.GEMINI_API_KEY_3 || "",
      geminiKey4: cfg.GEMINI_API_KEY_4 || "",
      geminiModel: cfg.GEMINI_MODEL || "gemini-3.8-flash",
      syncMode: cfg.GITHUB_SYNC_MODE || "local",
      githubToken: cfg.GITHUB_TOKEN || "",
      gistId: cfg.GITHUB_GIST_ID || "",
      githubRepo: cfg.GITHUB_REPO || "",
      githubPath: cfg.GITHUB_DATA_PATH || "data/orders.json",
      insideDhakaFee: Number(cfg.DEFAULT_INSIDE_DHAKA_FEE) || 60,
      outsideDhakaFee: Number(cfg.DEFAULT_OUTSIDE_DHAKA_FEE) || 120
    };
  }

  function loadSettings() {
    const defaults = getDefaults();
    try {
      const raw = localStorage.getItem(KEYS.SETTINGS);
      if (!raw) return defaults;
      const saved = JSON.parse(raw);
      return {
        appTitle: saved.appTitle || defaults.appTitle,
        agentName: saved.agentName || defaults.agentName,
        geminiKey: saved.geminiKey || defaults.geminiKey,
        geminiKey2: saved.geminiKey2 || defaults.geminiKey2,
        geminiKey3: saved.geminiKey3 || defaults.geminiKey3,
        geminiKey4: saved.geminiKey4 || defaults.geminiKey4,
        geminiModel: saved.geminiModel || defaults.geminiModel,
        syncMode: saved.syncMode || defaults.syncMode,
        githubToken: saved.githubToken || defaults.githubToken,
        gistId: saved.gistId || defaults.gistId,
        githubRepo: saved.githubRepo || defaults.githubRepo,
        githubPath: saved.githubPath || defaults.githubPath,
        insideDhakaFee: Number(saved.insideDhakaFee) || defaults.insideDhakaFee,
        outsideDhakaFee: Number(saved.outsideDhakaFee) || defaults.outsideDhakaFee
      };
    } catch {
      return defaults;
    }
  }

  function saveSettings(settings) {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  }

  function loadOrders() {
    try {
      const raw = localStorage.getItem(KEYS.ORDERS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function loadTemplateList(storageKey, defaultList) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return defaultList.map((t) => ({ ...t }));
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : defaultList.map((t) => ({ ...t }));
    } catch {
      return defaultList.map((t) => ({ ...t }));
    }
  }

  function saveTemplateList(storageKey, templates) {
    localStorage.setItem(storageKey, JSON.stringify(templates));
  }

  const loadPriceTemplates = () => loadTemplateList(KEYS.PRICE_TEMPLATES, DEFAULT_PRICE_TEMPLATES);
  const savePriceTemplates = (t) => saveTemplateList(KEYS.PRICE_TEMPLATES, t);
  const loadDiscountTemplates = () => loadTemplateList(KEYS.DISCOUNT_TEMPLATES, DEFAULT_DISCOUNT_TEMPLATES);
  const saveDiscountTemplates = (t) => saveTemplateList(KEYS.DISCOUNT_TEMPLATES, t);
  const loadDeliveryTemplates = () => loadTemplateList(KEYS.DELIVERY_TEMPLATES, DEFAULT_DELIVERY_TEMPLATES);
  const saveDeliveryTemplates = (t) => saveTemplateList(KEYS.DELIVERY_TEMPLATES, t);
  const loadProductTemplates = () => loadTemplateList(KEYS.PRODUCT_TEMPLATES, DEFAULT_PRODUCT_TEMPLATES);
  const saveProductTemplates = (t) => saveTemplateList(KEYS.PRODUCT_TEMPLATES, t);
  const loadNoteTemplates = () => loadTemplateList(KEYS.NOTE_TEMPLATES, DEFAULT_NOTE_TEMPLATES);
  const saveNoteTemplates = (t) => saveTemplateList(KEYS.NOTE_TEMPLATES, t);

  function hasLocalVault() {
    return Boolean(localStorage.getItem(KEYS.VAULT));
  }

  function loadVaultMeta() {
    try {
      const raw = localStorage.getItem(KEYS.VAULT_META);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        autoLockMinutes: parsed.autoLockMinutes !== undefined ? Number(parsed.autoLockMinutes) : 5,
        rememberOnDevice: parsed.rememberOnDevice !== false
      };
    } catch {
      return { autoLockMinutes: 5, rememberOnDevice: true };
    }
  }

  function saveVaultMeta(meta) {
    localStorage.setItem(
      KEYS.VAULT_META,
      JSON.stringify({
        autoLockMinutes: Number(meta?.autoLockMinutes ?? 5),
        rememberOnDevice: meta?.rememberOnDevice !== false
      })
    );
  }

  function clearPlaintextKeys() {
    PLAINTEXT_KEYS.forEach((k) => localStorage.removeItem(k));
  }

  async function saveEncryptedLocalVault(vaultPayload, passphrase) {
    if (!window.OrderSecurity) throw new Error("Security module not loaded");
    const envelope = await window.OrderSecurity.encryptJson(vaultPayload, passphrase);
    localStorage.setItem(KEYS.VAULT, JSON.stringify(envelope));
    clearPlaintextKeys();
    return envelope;
  }

  async function unlockEncryptedLocalVault(passphrase) {
    if (!window.OrderSecurity) throw new Error("Security module not loaded");
    const raw = localStorage.getItem(KEYS.VAULT);
    if (!raw) throw new Error("No encrypted vault found on this device.");
    const envelope = JSON.parse(raw);
    return window.OrderSecurity.decryptJson(envelope, passphrase);
  }

  function saveOrders(orders) {
    localStorage.setItem(KEYS.ORDERS, JSON.stringify(orders));
  }

  function loadDeletedMap() {
    try {
      const raw = localStorage.getItem(KEYS.DELETED);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveDeletedMap(map) {
    // Keep only recent 90 days of tombstones so payload stays light
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const pruned = {};
    for (const [id, ts] of Object.entries(map || {})) {
      if (Number(ts) >= cutoff) pruned[id] = Number(ts);
    }
    localStorage.setItem(KEYS.DELETED, JSON.stringify(pruned));
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = b64.replace(/\s+/g, "");
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  function ghHeaders(token) {
    return {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    };
  }

  function mergeDatasets(localOrders, localDeleted, remoteOrders, remoteDeleted) {
    const mergedDeleted = { ...(remoteDeleted || {}), ...(localDeleted || {}) };
    for (const [id, ts] of Object.entries(remoteDeleted || {})) {
      if (!mergedDeleted[id] || Number(ts) > Number(mergedDeleted[id])) {
        mergedDeleted[id] = Number(ts);
      }
    }

    const byId = new Map();
    const ingest = (list) => {
      for (const item of list || []) {
        if (!item || !item.id) continue;
        const itemUpdated = new Date(item.updatedAt || item.createdAt || 0).getTime();
        const delTs = mergedDeleted[item.id];
        if (delTs && delTs >= itemUpdated) continue;

        const existing = byId.get(item.id);
        if (!existing) {
          byId.set(item.id, item);
        } else {
          const existingUpdated = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
          if (itemUpdated >= existingUpdated) {
            byId.set(item.id, item);
          }
        }
      }
    };

    ingest(remoteOrders);
    ingest(localOrders);

    const mergedOrders = Array.from(byId.values()).sort(
      (a, b) => new Date(b.orderDate || b.createdAt).getTime() - new Date(a.orderDate || a.createdAt).getTime()
    );
    return { orders: mergedOrders, deleted: mergedDeleted };
  }

  async function encodeRemotePayload(rawPayload, passphrase) {
    if (!passphrase) {
      throw new Error("Master Passkey required before uploading data to GitHub (Zero-Leak Guard).");
    }
    if (!window.OrderSecurity) throw new Error("Security module not loaded");
    const envelope = await window.OrderSecurity.encryptJson(rawPayload, passphrase);
    return JSON.stringify(envelope, null, 2);
  }

  async function decodeRemotePayload(rawStr, passphrase) {
    const parsed = JSON.parse(rawStr || "{}");
    if (window.OrderSecurity && window.OrderSecurity.isEncryptedEnvelope(parsed)) {
      if (!passphrase) {
        const err = new Error("Cloud vault is encrypted. Enter your Master Passkey to unlock.");
        err.code = "VAULT_PASSPHRASE_REQUIRED";
        throw err;
      }
      const decrypted = await window.OrderSecurity.decryptJson(parsed, passphrase);
      return {
        orders: Array.isArray(decrypted.orders) ? decrypted.orders : [],
        deleted: decrypted.deleted || {},
        priceTemplates: Array.isArray(decrypted.priceTemplates) ? decrypted.priceTemplates : null,
        discountTemplates: Array.isArray(decrypted.discountTemplates) ? decrypted.discountTemplates : null,
        deliveryTemplates: Array.isArray(decrypted.deliveryTemplates) ? decrypted.deliveryTemplates : null,
        productTemplates: Array.isArray(decrypted.productTemplates) ? decrypted.productTemplates : null,
        noteTemplates: Array.isArray(decrypted.noteTemplates) ? decrypted.noteTemplates : null,
        wasEncrypted: true
      };
    }
    return {
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      deleted: parsed.deleted || {},
      priceTemplates: Array.isArray(parsed.priceTemplates) ? parsed.priceTemplates : null,
      discountTemplates: Array.isArray(parsed.discountTemplates) ? parsed.discountTemplates : null,
      deliveryTemplates: Array.isArray(parsed.deliveryTemplates) ? parsed.deliveryTemplates : null,
      productTemplates: Array.isArray(parsed.productTemplates) ? parsed.productTemplates : null,
      noteTemplates: Array.isArray(parsed.noteTemplates) ? parsed.noteTemplates : null,
      wasEncrypted: false
    };
  }

  async function createSecretGist(
    token,
    initialOrders = [],
    initialDeleted = {},
    initialTemplates = null,
    initialNoteTemplates = null,
    passphrase = "",
    initialDiscountTemplates = null,
    extraTemplates = {}
  ) {
    if (!token) throw new Error("GitHub Token required");
    const payload = {
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
      orders: initialOrders,
      deleted: initialDeleted,
      priceTemplates: Array.isArray(initialTemplates) ? initialTemplates : loadPriceTemplates(),
      discountTemplates: Array.isArray(initialDiscountTemplates) ? initialDiscountTemplates : loadDiscountTemplates(),
      deliveryTemplates: Array.isArray(extraTemplates?.deliveryTemplates)
        ? extraTemplates.deliveryTemplates
        : loadDeliveryTemplates(),
      productTemplates: Array.isArray(extraTemplates?.productTemplates)
        ? extraTemplates.productTemplates
        : loadProductTemplates(),
      noteTemplates: Array.isArray(initialNoteTemplates) ? initialNoteTemplates : loadNoteTemplates()
    };
    const encodedContent = await encodeRemotePayload(payload, passphrase);
    const res = await fetch("https://api.github.com/gists", {
      method: "POST",
      headers: ghHeaders(token),
      body: JSON.stringify({
        description: "Workspace E2E Encrypted Sync Blob",
        public: false,
        files: {
          "orders-db.json": {
            content: encodedContent
          }
        }
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub Gist creation failed (${res.status})`);
    }
    const data = await res.json();
    return data.id;
  }

  async function pullRemote(settings, passphrase = "") {
    if (!settings.githubToken) throw new Error("GitHub Token missing");

    if (settings.syncMode === "gist") {
      if (!settings.gistId) throw new Error("Gist ID missing");
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(settings.gistId)}`, {
        headers: ghHeaders(settings.githubToken),
        cache: "no-store"
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `Failed to read Gist (${res.status})`);
      }
      const data = await res.json();
      const file = data.files && (data.files["orders-db.json"] || Object.values(data.files)[0]);
      if (!file) return { orders: [], deleted: {} };

      let rawContent = file.content;
      if (file.truncated && file.raw_url) {
        const rawRes = await fetch(file.raw_url, { cache: "no-store" });
        rawContent = await rawRes.text();
      }
      return decodeRemotePayload(rawContent, passphrase);
    }

    if (settings.syncMode === "repo") {
      if (!settings.githubRepo) throw new Error("GitHub Repo missing (owner/repo)");
      const path = (settings.githubPath || "data/orders.json").replace(/^\/+/, "");
      const url = `https://api.github.com/repos/${settings.githubRepo}/contents/${path}`;
      const res = await fetch(url, {
        headers: ghHeaders(settings.githubToken),
        cache: "no-store"
      });
      if (res.status === 404) {
        return { orders: [], deleted: {}, priceTemplates: null, noteTemplates: null, sha: null };
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `Failed to read repo file (${res.status})`);
      }
      const data = await res.json();
      const decoded = base64ToUtf8(data.content || "");
      const unpacked = await decodeRemotePayload(decoded, passphrase);
      return {
        ...unpacked,
        sha: data.sha
      };
    }

    throw new Error("Cloud sync is disabled (Local Only)");
  }

  async function pushRemote(
    settings,
    orders,
    deleted,
    priceTemplates = null,
    noteTemplates = null,
    passphrase = "",
    discountTemplates = null,
    extraTemplates = {}
  ) {
    if (!settings.githubToken) throw new Error("GitHub Token missing");
    const payload = {
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
      orders,
      deleted,
      priceTemplates: Array.isArray(priceTemplates) ? priceTemplates : loadPriceTemplates(),
      discountTemplates: Array.isArray(discountTemplates) ? discountTemplates : loadDiscountTemplates(),
      deliveryTemplates: Array.isArray(extraTemplates?.deliveryTemplates)
        ? extraTemplates.deliveryTemplates
        : loadDeliveryTemplates(),
      productTemplates: Array.isArray(extraTemplates?.productTemplates)
        ? extraTemplates.productTemplates
        : loadProductTemplates(),
      noteTemplates: Array.isArray(noteTemplates) ? noteTemplates : loadNoteTemplates()
    };
    const contentStr = await encodeRemotePayload(payload, passphrase);

    if (settings.syncMode === "gist") {
      if (!settings.gistId) throw new Error("Gist ID missing");
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(settings.gistId)}`, {
        method: "PATCH",
        headers: ghHeaders(settings.githubToken),
        body: JSON.stringify({
          files: {
            "orders-db.json": { content: contentStr }
          }
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `Failed to update Gist (${res.status})`);
      }
      return true;
    }

    if (settings.syncMode === "repo") {
      if (!settings.githubRepo) throw new Error("GitHub Repo missing (owner/repo)");
      const path = (settings.githubPath || "data/orders.json").replace(/^\/+/, "");
      const url = `https://api.github.com/repos/${settings.githubRepo}/contents/${path}`;

      let sha = null;
      const headRes = await fetch(url, { headers: ghHeaders(settings.githubToken), cache: "no-store" });
      if (headRes.ok) {
        const existing = await headRes.json();
        sha = existing.sha;
      }

      const body = {
        message: `Sync encrypted vault (${orders.length} records)`,
        content: utf8ToBase64(contentStr)
      };
      if (sha) body.sha = sha;

      const putRes = await fetch(url, {
        method: "PUT",
        headers: ghHeaders(settings.githubToken),
        body: JSON.stringify(body)
      });
      if (!putRes.ok) {
        const err = await putRes.json().catch(() => ({}));
        throw new Error(err.message || `Failed to write repo file (${putRes.status})`);
      }
      return true;
    }

    throw new Error("Cloud sync is disabled (Local Only)");
  }

  function mergeTemplates(localList, remoteList) {
    if (!Array.isArray(remoteList)) return localList;
    const byKey = new Map();
    for (const t of [...remoteList, ...localList]) {
      if (!t || !t.id) continue;
      byKey.set(t.id, t);
    }
    return Array.from(byKey.values());
  }

  async function syncBidirectional(
    settings,
    localOrders,
    localDeleted,
    localTemplates = null,
    localNoteTemplates = null,
    passphrase = "",
    persistToLocalDisk = true,
    localDiscountTemplates = null,
    extraTemplates = {}
  ) {
    if (!passphrase) {
      throw new Error("Set & unlock your Master Passkey before syncing to GitHub.");
    }
    const remote = await pullRemote(settings, passphrase);
    const merged = mergeDatasets(localOrders, localDeleted, remote.orders, remote.deleted);
    const activeLocalTemplates = Array.isArray(localTemplates) ? localTemplates : loadPriceTemplates();
    const mergedTemplates = mergeTemplates(activeLocalTemplates, remote.priceTemplates);
    const activeLocalDiscounts = Array.isArray(localDiscountTemplates)
      ? localDiscountTemplates
      : loadDiscountTemplates();
    const mergedDiscountTemplates = mergeTemplates(activeLocalDiscounts, remote.discountTemplates);
    const activeLocalDelivery = Array.isArray(extraTemplates?.deliveryTemplates)
      ? extraTemplates.deliveryTemplates
      : loadDeliveryTemplates();
    const mergedDeliveryTemplates = mergeTemplates(activeLocalDelivery, remote.deliveryTemplates);
    const activeLocalProducts = Array.isArray(extraTemplates?.productTemplates)
      ? extraTemplates.productTemplates
      : loadProductTemplates();
    const mergedProductTemplates = mergeTemplates(activeLocalProducts, remote.productTemplates);
    const activeLocalNotes = Array.isArray(localNoteTemplates) ? localNoteTemplates : loadNoteTemplates();
    const mergedNoteTemplates = mergeTemplates(activeLocalNotes, remote.noteTemplates);

    if (persistToLocalDisk) {
      await saveEncryptedLocalVault(
        {
          orders: merged.orders,
          deleted: merged.deleted,
          priceTemplates: mergedTemplates,
          discountTemplates: mergedDiscountTemplates,
          deliveryTemplates: mergedDeliveryTemplates,
          productTemplates: mergedProductTemplates,
          noteTemplates: mergedNoteTemplates,
          settings
        },
        passphrase
      );
    }

    await pushRemote(
      settings,
      merged.orders,
      merged.deleted,
      mergedTemplates,
      mergedNoteTemplates,
      passphrase,
      mergedDiscountTemplates,
      { deliveryTemplates: mergedDeliveryTemplates, productTemplates: mergedProductTemplates }
    );
    return {
      ...merged,
      priceTemplates: mergedTemplates,
      discountTemplates: mergedDiscountTemplates,
      deliveryTemplates: mergedDeliveryTemplates,
      productTemplates: mergedProductTemplates,
      noteTemplates: mergedNoteTemplates
    };
  }

  function wipeLocalBrowser() {
    Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  }

  return {
    KEYS,
    loadSettings,
    saveSettings,
    loadOrders,
    saveOrders,
    loadPriceTemplates,
    savePriceTemplates,
    loadDiscountTemplates,
    saveDiscountTemplates,
    loadDeliveryTemplates,
    saveDeliveryTemplates,
    loadProductTemplates,
    saveProductTemplates,
    loadNoteTemplates,
    saveNoteTemplates,
    loadDeletedMap,
    saveDeletedMap,
    hasLocalVault,
    loadVaultMeta,
    saveVaultMeta,
    clearPlaintextKeys,
    saveEncryptedLocalVault,
    unlockEncryptedLocalVault,
    createSecretGist,
    pullRemote,
    pushRemote,
    syncBidirectional,
    mergeDatasets,
    wipeLocalBrowser
  };
})();
