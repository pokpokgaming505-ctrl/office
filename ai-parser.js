// Gemini Free-Tier AI Extractor + Smart Offline Notepad Parser
window.OrderAI = (() => {
  const FALLBACK_MODELS = [
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash"
  ];

  const DHAKA_HINTS = [
    "dhaka", "ঢাকা", "mirpur", "মিরপুর", "uttara", "উত্তরা", "dhanmondi", "ধানমন্ডি",
    "gulshan", "গুলশান", "banani", "বনানী", "mohammadpur", "মোহাম্মদপুর", "badda", "বাড্ডা",
    "motijheel", "মতিঝিল", "bashundhara", "বসুন্ধরা", "jatrabari", "যাত্রাবাড়ী", "khilgaon", "খিলগাঁও",
    "rampura", "রামপুরা", "wari", "ওয়ারী", "farmgate", "ফার্মগেট", "tejgaon", "তেজগাঁও",
    "mugda", "মুগদা", "demra", "ডেমরা", "kamrangirchar", "lalbagh", "লালবাগ", "savar", "সাভার",
    "keraniganj", "কেরানীগঞ্জ", "ashulia", "আশুলিয়া"
  ];

  function normalizeDigits(str) {
    if (!str) return "";
    const bn = "০১২৩৪৫৬৭৮৯";
    return String(str).replace(/[০-৯]/g, (d) => String(bn.indexOf(d)));
  }

  function extractNumber(str) {
    const clean = normalizeDigits(str).replace(/,/g, "");
    const match = clean.match(/\d+(\.\d+)?/);
    return match ? Math.round(Number(match[0])) : null;
  }

  function normalizePhone(raw) {
    let digits = normalizeDigits(raw).replace(/[^\d+]/g, "");
    if (digits.startsWith("+88")) digits = digits.slice(3);
    else if (digits.startsWith("8801")) digits = digits.slice(2);
    return digits;
  }

  function normalizeStatus(raw) {
    const s = String(raw || "").toLowerCase().trim();
    if (!s) return "Pending";
    if (s.includes("ready") || s.includes("ship") || s.includes("রেডি") || s.includes("শিপ")) return "ReadyToShip";
    if (s.includes("confirm") || s.includes("কনফার্ম") || s === "ok" || s === "done") return "Confirmed";
    if (s.includes("follow") || s.includes("ফলো") || s.includes("hold") || s.includes("later")) return "FollowUp";
    if (s.includes("cancel") || s.includes("ক্যান্সেল") || s.includes("ক্যানসেল") || s.includes("বাতিল") || s.includes("cut")) return "Cancelled";
    if (s.includes("abandon") || s.includes("অ্যাবান") || s.includes("এবান") || s.includes("half") || s.includes("অর্ধেক") || s.includes("incomplete")) return "Abandoned";
    if (s.includes("pending") || s.includes("পেন্ডিং") || s.includes("new")) return "Pending";
    return "Pending";
  }

  function inferDeliveryZone(address, explicitFee) {
    if (explicitFee === 60) return { zone: "inside", fee: 60 };
    if (explicitFee === 120) return { zone: "outside", fee: 120 };
    const lower = String(address || "").toLowerCase();
    const isDhaka = DHAKA_HINTS.some((kw) => lower.includes(kw));
    if (explicitFee !== null && explicitFee !== undefined && !Number.isNaN(explicitFee)) {
      return {
        zone: explicitFee <= 80 ? "inside" : "outside",
        fee: explicitFee
      };
    }
    return isDhaka ? { zone: "inside", fee: 60 } : { zone: "outside", fee: 120 };
  }

  function sanitizeOrderRecord(raw) {
    const address = String(raw.address || "").trim();
    const explicitDelivery = raw.deliveryFee !== undefined && raw.deliveryFee !== null && raw.deliveryFee !== ""
      ? extractNumber(String(raw.deliveryFee))
      : null;
    const zoneInfo = inferDeliveryZone(address, explicitDelivery);

    const price = extractNumber(String(raw.price ?? 0)) || 0;
    const discount = extractNumber(String(raw.discount ?? 0)) || 0;
    const phone = normalizePhone(raw.phone || "");
    const status = normalizeStatus(raw.status);
    const regularText = String(raw.regularCustomer || raw.notes || "").toLowerCase();
    const isRegular = Boolean(
      raw.regularCustomer === true ||
      regularText.includes("regular") ||
      regularText.includes("রেগুলার") ||
      regularText.includes("vip") ||
      regularText.includes("repeat")
    );

    return {
      customerName: String(raw.customerName || "Unknown Customer").trim(),
      address: address || "Address pending",
      phone: phone || "",
      product: String(raw.product || "Hair & Beard Trimmer").trim(),
      price,
      deliveryZone: raw.deliveryZone === "inside" || raw.deliveryZone === "outside" ? raw.deliveryZone : zoneInfo.zone,
      deliveryFee: explicitDelivery !== null ? explicitDelivery : zoneInfo.fee,
      discount,
      status,
      regularCustomer: isRegular,
      notes: String(raw.notes || "").trim()
    };
  }

  // Deterministic Offline / Smart Notepad Parser
  function parseLocally(rawText) {
    const text = normalizeDigits(rawText).trim();
    if (!text) return [];

    // Split multiple orders if separated by blank lines or ---
    const blocks = text.split(/\n\s*(?:---+|\n)\s*/).map((b) => b.trim()).filter(Boolean);
    const results = [];

    for (const block of blocks) {
      let lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      // If pasted as a single comma-separated line
      if (lines.length === 1 && lines[0].includes(",")) {
        lines = lines[0].split(",").map((p) => p.trim()).filter(Boolean);
      }

      const record = {
        customerName: "",
        address: "",
        phone: "",
        product: "Hair & Beard Trimmer",
        price: 0,
        deliveryFee: null,
        discount: 0,
        status: "Pending",
        regularCustomer: false,
        notes: ""
      };

      const unlabeled = [];

      for (const line of lines) {
        const lower = line.toLowerCase();
        // Check labeled patterns first
        const labelMatch = line.match(/^(name|নাম|customer|address|ঠিকানা|phone|mobile|মোবাইল|নাম্বার|number|price|দাম|amount|delivery|ডেলিভারি|charge|fee|discount|ডিসকাউন্ট|disc|status|স্ট্যাটাস|product|প্রোডাক্ট|item|note|নোট)\s*[:\-=]\s*(.+)$/i);
        if (labelMatch) {
          const key = labelMatch[1].toLowerCase();
          const val = labelMatch[2].trim();
          if (["name", "নাম", "customer"].includes(key)) record.customerName = val;
          else if (["address", "ঠিকানা"].includes(key)) record.address = val;
          else if (["phone", "mobile", "মোবাইল", "নাম্বার", "number"].includes(key)) record.phone = normalizePhone(val);
          else if (["price", "দাম", "amount"].includes(key)) record.price = extractNumber(val) || 0;
          else if (["delivery", "ডেলিভারি", "charge", "fee"].includes(key)) record.deliveryFee = extractNumber(val);
          else if (["discount", "ডিসকাউন্ট", "disc"].includes(key)) record.discount = extractNumber(val) || 0;
          else if (["status", "স্ট্যাটাস"].includes(key)) record.status = normalizeStatus(val);
          else if (["product", "প্রোডাক্ট", "item"].includes(key)) record.product = val;
          else if (["note", "নোট"].includes(key)) record.notes = val;
          continue;
        }

        // Check regular customer flag in any line
        if (lower.includes("regular") || lower.includes("রেগুলার") || lower.includes("vip")) {
          record.regularCustomer = true;
        }

        // Phone line heuristic (BD phone 01xxxxxxxxx)
        const phoneMatch = line.match(/(?:\+?88)?01[3-9]\d{8}/);
        if (phoneMatch && !record.phone) {
          record.phone = normalizePhone(phoneMatch[0]);
          const leftover = line.replace(phoneMatch[0], "").trim();
          if (leftover.length > 2) unlabeled.push(leftover);
          continue;
        }

        // Explicit status line
        if (/^(confirmed|confirm|follow\s*up|followup|pending|cancelled|canceled|abandoned|ready\s*to\s*ship|কনফার্ম|ফলোআপ|পেন্ডিং|ক্যান্সেল|অ্যাবানডনড)$/i.test(lower.replace(/[\.\!]/g, ""))) {
          record.status = normalizeStatus(line);
          continue;
        }

        unlabeled.push(line);
      }

      // Positional assignment matching the user's 7-line notepad template:
      // 1: Name, 2: Address, 3: (Phone already captured or here), 4: Price, 5: Delivery, 6: Discount, 7: Status, 8: Extra
      const textLines = [];
      const numberLines = [];

      for (const item of unlabeled) {
        const lower = item.toLowerCase();
        if (/^(no|none|nai|নাই|না|zero)$/i.test(lower)) {
          numberLines.push(0);
          continue;
        }
        const isAddressHint = /(house|road|rd\b|sector|sec\b|block|flat|floor|lane|village|thana|district|বাসা|বাড়ি|রোড|সেক্টর|থানা|জেলা|গ্রাম)/i.test(lower);
        if (/^\d+(?:\s*(?:tk|taka|৳|bdt))?$/i.test(lower)) {
          numberLines.push(extractNumber(item) || 0);
        } else if (/(confirmed|confirm|follow\s*up|followup|pending|cancelled|canceled|abandoned|ready\s*to\s*ship|কনফার্ম|ফলোআপ|পেন্ডিং|ক্যান্সেল|অ্যাবানডনড)/i.test(lower) && item.split(/\s+/).length <= 4) {
          record.status = normalizeStatus(item);
        } else if (!isAddressHint && /(discount|ডিসকাউন্ট|disc\b)/i.test(lower) && /\d/.test(item)) {
          const n = extractNumber(item);
          if (n !== null) record.discount = n;
        } else if (!isAddressHint && /(delivery|ডেলিভারি|courier|charge|fee)/i.test(lower) && /\d/.test(item)) {
          const n = extractNumber(item);
          if (n !== null) record.deliveryFee = n;
        } else if (!isAddressHint && /(price|দাম)/i.test(lower) && /\d/.test(item)) {
          const n = extractNumber(item);
          if (n !== null && !record.price) record.price = n;
        } else {
          textLines.push(item);
        }
      }

      if (!record.customerName && textLines.length > 0) record.customerName = textLines.shift();
      if (!record.address && textLines.length > 0) record.address = textLines.shift();
      if (textLines.length > 0) {
        const extra = textLines.join(" | ");
        if (/trimmer|shaver|kemei|vgr|t9|philips|মেশিন|ট্রিমার/i.test(extra)) {
          record.product = extra;
        } else {
          record.notes = record.notes ? `${record.notes} | ${extra}` : extra;
        }
      }

      if (!record.price && numberLines.length > 0) record.price = numberLines.shift();
      if (record.deliveryFee === null && numberLines.length > 0) record.deliveryFee = numberLines.shift();
      if (!record.discount && numberLines.length > 0) record.discount = numberLines.shift();

      results.push(sanitizeOrderRecord(record));
    }

    return results;
  }

  async function callGeminiModel(apiKey, model, promptText) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json"
        }
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || `HTTP ${res.status}`;
      const error = new Error(msg);
      error.status = res.status;
      throw error;
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!text) throw new Error("Empty response from Gemini");
    return text;
  }

  async function discoverAvailableFlashModel(apiKey) {
    const cached = sessionStorage.getItem("orderflow_working_model");
    if (cached) return cached;

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return null;
    const data = await res.json();
    const models = data?.models || [];
    const flash = models.find(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent") &&
        m.name.toLowerCase().includes("flash")
    ) || models.find(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
    );
    if (!flash) return null;
    const cleanName = flash.name.replace(/^models\//, "");
    sessionStorage.setItem("orderflow_working_model", cleanName);
    return cleanName;
  }

  async function generateWithFallback(apiKey, preferredModel, promptText) {
    const candidates = Array.from(new Set([preferredModel, ...FALLBACK_MODELS].filter(Boolean)));
    let lastErr = null;

    for (const model of candidates) {
      try {
        const text = await callGeminiModel(apiKey, model, promptText);
        sessionStorage.setItem("orderflow_working_model", model);
        return { text, modelUsed: model };
      } catch (err) {
        lastErr = err;
        // Invalid API key or quota exhaustion shouldn't silently loop forever, except 404/unsupported model
        if (err.status === 400 && /api key/i.test(err.message)) throw err;
        if (err.status === 401 || err.status === 403) throw err;
      }
    }

    // Last resort: dynamically discover available model from /v1beta/models
    const discovered = await discoverAvailableFlashModel(apiKey);
    if (discovered && !candidates.includes(discovered)) {
      const text = await callGeminiModel(apiKey, discovered, promptText);
      return { text, modelUsed: discovered };
    }

    throw lastErr || new Error("Gemini API request failed");
  }

  async function parseOrders(rawText, settings) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed) throw new Error("Please paste order text first.");

    const apiKey = (settings?.geminiKey || "").trim();
    if (!apiKey) {
      return {
        orders: parseLocally(trimmed),
        engine: "Smart Local Parser (No Gemini Key set)"
      };
    }

    const prompt = `You are a structured data extractor for a Bangladeshi e-commerce call center selling hair & beard trimmers.
Convert the following pasted notepad text or Banglish/Bengali/English order note(s) into a JSON array of order objects.
There may be 1 order or multiple orders separated by blank lines or dividers.

Rules:
- Convert any Bengali digits (০১২৩৪৫৬৭৮৯) to standard English digits.
- Normalize Bangladesh phone numbers (e.g. 017XXXXXXXX).
- Delivery fee rule: Inside Dhaka is 60, Outside Dhaka is 120 unless a specific fee is stated.
- Map status strictly to one of: "Pending", "FollowUp", "Confirmed", "ReadyToShip", "Cancelled", "Abandoned".
  (Examples: "কনফার্ম"/"ok" -> "Confirmed", "ফলোআপ" -> "FollowUp", "অর্ধেক"/"abandoned" -> "Abandoned", "ক্যানসেল"/"বাতিল" -> "Cancelled", "রেডি" -> "ReadyToShip").
- If discount is "nai", "no", "0", or omitted, set discount to 0.
- Set regularCustomer to true if the text mentions regular, repeat, VIP, or রেগুলার.
- If product is not explicitly stated, use "Hair & Beard Trimmer".

Return ONLY a valid JSON array matching this schema:
[
  {
    "customerName": "string",
    "address": "string",
    "phone": "string",
    "product": "string",
    "price": number,
    "deliveryFee": number,
    "discount": number,
    "status": "Pending | FollowUp | Confirmed | ReadyToShip | Cancelled | Abandoned",
    "regularCustomer": boolean,
    "notes": "string"
  }
]

INPUT TEXT:
"""
${trimmed}
"""`;

    try {
      const { text, modelUsed } = await generateWithFallback(
        apiKey,
        settings?.geminiModel || "gemini-3.8-flash",
        prompt
      );
      const cleanedJson = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();
      const parsed = JSON.parse(cleanedJson);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return {
        orders: arr.map(sanitizeOrderRecord),
        engine: `Gemini AI (${modelUsed})`
      };
    } catch (err) {
      // Graceful fallback to Smart Local Parser if network fails or rate-limited
      const localOrders = parseLocally(trimmed);
      return {
        orders: localOrders,
        engine: `Smart Local Parser (Gemini fallback: ${err.message})`
      };
    }
  }

  async function testConnection(apiKey, preferredModel) {
    if (!apiKey || !apiKey.trim()) throw new Error("Enter a Gemini API Key first.");
    const { text, modelUsed } = await generateWithFallback(
      apiKey.trim(),
      preferredModel || "gemini-3.8-flash",
      'Return JSON: {"ok": true, "message": "connected"}'
    );
    return { modelUsed, reply: text };
  }

  return {
    parseOrders,
    parseLocally,
    testConnection,
    normalizePhone,
    normalizeStatus,
    normalizeDigits
  };
})();
