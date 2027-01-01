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

  // Runtime quota cooldown map per API key so exhausted accounts auto-failover cleanly
  const keyCooldowns = new Map();
  let lastActiveKeyInfo = null;

  function normalizeDigits(str) {
    if (!str) return "";
    const bn = "০১২৩৪৫৬৭৮৯";
    return String(str).replace(/[০-৯]/g, (d) => String(bn.indexOf(d)));
  }

  // Convert common Bengali spoken currency words before numeric extraction
  function normalizeSpokenNumbers(str) {
    let s = normalizeDigits(str);
    const wordMap = [
      [/দেড়\s*হাজার|দের\s*হাজার|der\s*hajar/gi, "1500"],
      [/আড়াই\s*হাজার|arai\s*hajar/gi, "2500"],
      [/এক\s*হাজার|ek\s*hajar/gi, "1000"],
      [/দুই\s*হাজার|dui\s*hajar/gi, "2000"],
      [/তিন\s*হাজার|tin\s*hajar/gi, "3000"],
      [/বারো\s*শ(?:ো)?|baro\s*sho/gi, "1200"],
      [/তেরো\s*শ(?:ো)?|tero\s*sho/gi, "1300"],
      [/চৌদ্দ\s*শ(?:ো)?|chouddo\s*sho/gi, "1400"],
      [/পনেরো\s*শ(?:ো)?|ponero\s*sho/gi, "1500"],
      [/ষোলো?\s*শ(?:ো)?|sholo\s*sho/gi, "1600"],
      [/আঠারো\s*শ(?:ো)?|atharo\s*sho/gi, "1800"],
      [/পাঁচ\s*শ(?:ো)?|pach\s*sho/gi, "500"],
      [/ছয়\s*শ(?:ো)?|choy\s*sho/gi, "600"],
      [/সাত\s*শ(?:ো)?|sat\s*sho/gi, "700"],
      [/আট\s*শ(?:ো)?|at\s*sho/gi, "800"],
      [/নয়\s*শ(?:ো)?|noy\s*sho/gi, "900"],
      [/এক\s*শ(?:ো)?|ek\s*sho/gi, "100"],
      [/দুই\s*শ(?:ো)?|dui\s*sho/gi, "200"],
      [/তিন\s*শ(?:ো)?|tin\s*sho/gi, "300"],
      [/চার\s*শ(?:ো)?|char\s*sho/gi, "400"],
      [/পঞ্চাশ/gi, "50"],
      [/ষাট/gi, "60"]
    ];
    for (const [re, rep] of wordMap) {
      s = s.replace(re, rep);
    }
    return s;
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

  function inferDeliveryZone(address, explicitFee, defaultZone = null) {
    if (explicitFee === 60) return { zone: "inside", fee: 60 };
    if (explicitFee === 120) return { zone: "outside", fee: 120 };
    const lower = String(address || "").trim().toLowerCase();
    const isDhaka = DHAKA_HINTS.some((kw) => lower.includes(kw));
    if (explicitFee !== null && explicitFee !== undefined && !Number.isNaN(explicitFee)) {
      return {
        zone: explicitFee <= 80 ? "inside" : "outside",
        fee: explicitFee
      };
    }
    if (!lower && (defaultZone === "inside" || defaultZone === "outside")) {
      return defaultZone === "inside" ? { zone: "inside", fee: 60 } : { zone: "outside", fee: 120 };
    }
    return isDhaka ? { zone: "inside", fee: 60 } : { zone: "outside", fee: 120 };
  }

  function sanitizeOrderRecord(raw, options = {}) {
    const address = String(raw.address || "").trim();
    const explicitDelivery = raw.deliveryFee !== undefined && raw.deliveryFee !== null && raw.deliveryFee !== ""
      ? extractNumber(String(raw.deliveryFee))
      : null;
    const zoneHint = raw.deliveryZone === "inside" || raw.deliveryZone === "outside"
      ? raw.deliveryZone
      : null;
    const insideFee = Number(options.insideFee) || 60;
    const outsideFee = Number(options.outsideFee) || 120;
    let zoneInfo = inferDeliveryZone(address, explicitDelivery, options.defaultZone);
    if (explicitDelivery === null && zoneHint) {
      zoneInfo = { zone: zoneHint, fee: zoneHint === "inside" ? insideFee : outsideFee };
    }

    const price = extractNumber(String(raw.price ?? 0)) || 0;
    const discount = extractNumber(String(raw.discount ?? 0)) || 0;
    let phone = normalizePhone(raw.phone || "");
    if (!phone && raw.phoneLast4) {
      const l4 = normalizeDigits(String(raw.phoneLast4)).replace(/\D/g, "").slice(-4);
      if (l4.length === 4) phone = l4;
    }

    const rawStatus = String(raw.status || "").trim();
    const status = rawStatus ? normalizeStatus(rawStatus) : (options.defaultStatus || "Pending");
    const regularText = String(raw.regularCustomer || raw.notes || "").toLowerCase();
    const isRegular = Boolean(
      raw.regularCustomer === true ||
      regularText.includes("regular") ||
      regularText.includes("রেগুলার") ||
      regularText.includes("রিপিট") ||
      regularText.includes("vip") ||
      regularText.includes("repeat")
    );

    const last4 = phone.slice(-4);
    const fallbackName = last4.length === 4 && !raw.customerName ? `Customer ••${last4}` : "Unknown Customer";
    const parsedRating = [100, 75, 50, 25].includes(Number(raw.customerRating))
      ? Number(raw.customerRating)
      : undefined;

    const clean = {
      customerName: String(raw.customerName || "").trim() || fallbackName,
      address: address || (options.isQuick ? (zoneInfo.zone === "inside" ? "Inside Dhaka" : "Outside Dhaka") : "Address pending"),
      phone: phone || "",
      product: String(raw.product || "Hair & Beard Trimmer").trim(),
      price,
      deliveryZone: zoneHint || zoneInfo.zone,
      deliveryFee: explicitDelivery !== null ? explicitDelivery : zoneInfo.fee,
      discount,
      status,
      regularCustomer: isRegular,
      abandonedConverted: Boolean(raw.abandonedConverted),
      notes: String(raw.notes || "").trim()
    };
    if (parsedRating !== undefined) clean.customerRating = parsedRating;
    return clean;
  }

  // Extract fields from unordered / conversational voice or story-like Banglish/Bengali text
  function extractConversationalFields(block, options = {}) {
    let working = normalizeSpokenNumbers(block).trim();
    const record = {
      customerName: "",
      address: "",
      phone: "",
      product: "Hair & Beard Trimmer",
      price: 0,
      deliveryZone: null,
      deliveryFee: null,
      discount: 0,
      status: options.defaultStatus || "",
      regularCustomer: false,
      abandonedConverted: false,
      notes: ""
    };

    const stripChunk = (fullStr, start, len) =>
      `${fullStr.slice(0, start)} ${fullStr.slice(start + len)}`.replace(/\s+/g, " ").trim();

    // 1. Check regular / repeat / abandoned bonus flags
    if (/(regular|রেগুলার|রিপিট|পুরানো\s*কাস্টমার|repeat|vip)/i.test(working)) {
      record.regularCustomer = true;
    }
    if (/(abandoned\s*(?:recovery|bonus|converted)|অ্যাবানডনড?\s*(?:থেকে\s*)?কনফার্ম|কমিশন|রিকভারি|বোনাস)/i.test(working)) {
      record.abandonedConverted = true;
    }

    // 2. Explicit Product match
    const prodMatch = working.match(/(?:প্রোডাক্ট|আইটেম|মডেল|product|item)\s*[:\-=]?\s*([A-Za-z0-9\u0980-\u09FF\s\-\.\+]{2,40}?)(?=\s+(?:দাম|প্রাইস|price|ডেলিভারি|delivery|ডিসকাউন্ট|discount|নাম্বার|নম্বর|ফোন|phone|নাম|name|ঠিকানা|address|স্ট্যাটাস|status|নোট|note)|[,;\n]|$)/i);
    if (prodMatch) {
      record.product = prodMatch[1].trim();
      working = stripChunk(working, prodMatch.index, prodMatch[0].length);
    } else {
      const modelHint = working.match(/(?:vintage\s*t9|kemei\s*km[-\s]*\d+|vgr\s*v[-\s]*\d+|philips\s*[a-z0-9\-]*|ট্রিমার|মেশিন)/i);
      if (modelHint) record.product = modelHint[0].trim();
    }

    // 3. Full BD Phone (11 digits) or Labeled Last-4 digits
    const fullPhoneMatch = working.match(/(?:\+?88)?(01[3-9]\d{8})\b/);
    if (fullPhoneMatch) {
      record.phone = normalizePhone(fullPhoneMatch[1]);
      working = stripChunk(working, fullPhoneMatch.index, fullPhoneMatch[0].length);
    } else {
      const last4Match = working.match(/(?:last\s*4(?:\s*digits?)?|last\s*digit|শেষ(?:ের)?\s*(?:৪|4|চার)?\s*(?:ডিজিট|সংখ্যা|নম্বর|নাম্বার)?|ফোন\s*(?:নাম্বার|নম্বর)?|মোবাইল\s*(?:নাম্বার|নম্বর)?|নাম্বার|নম্বর|number|phone|phn|digit)\s*(?:হচ্ছে|হলো|[:\-=])?\s*(\d{4})\b/i);
      if (last4Match) {
        record.phone = last4Match[1];
        working = stripChunk(working, last4Match.index, last4Match[0].length);
      }
    }

    // 4. Discount (capture BEFORE generic price so "100 taka discount" isn't treated as product price)
    const discRe1 = /(?:ডিসকাউন্ট|ছাড়|কম|লেস|discount|disc)\s*(?:দিয়েছি|দিলাম|হচ্ছে|করেছি|হবে|[:\-=])?\s*(\d{1,5})(?:\s*(?:টাকা|taka|tk|৳|bdt))?/i;
    const discRe2 = /(\d{1,5})\s*(?:টাকা|taka|tk|৳|bdt)?\s*(?:ডিসকাউন্ট|ছাড়|লেস|discount|disc)/i;
    const dm1 = working.match(discRe1);
    const dm2 = !dm1 && working.match(discRe2);
    const dm = dm1 || dm2;
    if (dm) {
      record.discount = Number(dm[1]) || 0;
      working = stripChunk(working, dm.index, dm[0].length);
    }

    // 5. Delivery Fee & Zone
    const delNumRe = /(?:ডেলিভারি(?:\s*(?:ফি|চার্জ))?|চার্জ|delivery(?:\s*(?:fee|charge))?)\s*(?:হচ্ছে|[:\-=])?\s*(\d{1,4})(?:\s*(?:টাকা|taka|tk|৳|bdt))?/i;
    const dnm = working.match(delNumRe);
    if (dnm) {
      record.deliveryFee = Number(dnm[1]);
      record.deliveryZone = record.deliveryFee <= 80 ? "inside" : "outside";
      working = stripChunk(working, dnm.index, dnm[0].length);
    }
    if (/(?:ঢাকার\s*(?:বাইরে|বাহিরে)|আউটসাইড(?:\s*ঢাকা)?|outside(?:\s*dhaka)?)/i.test(working)) {
      record.deliveryZone = "outside";
      if (record.deliveryFee === null) record.deliveryFee = Number(options.outsideFee) || 120;
      working = working.replace(/(?:ঢাকার\s*(?:বাইরে|বাহিরে)|আউটসাইড(?:\s*ঢাকা)?|outside(?:\s*dhaka)?)/gi, " ").replace(/\s+/g, " ").trim();
    } else if (/(?:ঢাকার\s*(?:ভিতরে|ভেতরে)|ইনসাইড(?:\s*ঢাকা)?|inside(?:\s*dhaka)?)/i.test(working)) {
      record.deliveryZone = "inside";
      if (record.deliveryFee === null) record.deliveryFee = Number(options.insideFee) || 60;
      working = working.replace(/(?:ঢাকার\s*(?:ভিতরে|ভেতরে)|ইনসাইড(?:\s*ঢাকা)?|inside(?:\s*dhaka)?)/gi, " ").replace(/\s+/g, " ").trim();
    }

    // 6. Product Price
    const priceRe1 = /(?:দাম|প্রাইস|টাকা|মুল্য|মূল্য|price|amount|bill)\s*(?:হচ্ছে|হলো|[:\-=])?\s*(\d{2,6})(?:\s*(?:টাকা|taka|tk|৳|bdt))?/i;
    const priceRe2 = /(\d{2,6})\s*(?:টাকা|taka|tk|৳|bdt)\b/i;
    const pm1 = working.match(priceRe1);
    const pm2 = !pm1 && working.match(priceRe2);
    const pm = pm1 || pm2;
    if (pm) {
      record.price = Number(pm[1]) || 0;
      working = stripChunk(working, pm.index, pm[0].length);
    }

    // 7. Status anywhere in text
    const statusPatterns = [
      [/(?:ready\s*to\s*ship|রেডি\s*টু\s*শিপ|রেডি\s*শিপ)/i, "ReadyToShip"],
      [/(?:follow\s*up|followup|ফলো\s*আপ|ফলোআপ)/i, "FollowUp"],
      [/(?:cancelled|canceled|cancel|ক্যানসেল|ক্যান্সেল|বাতিল)/i, "Cancelled"],
      [/(?:abandoned|abandon|অ্যাবানডনড?|এবানডনড?|অর্ধেক)/i, "Abandoned"],
      [/(?:confirmed|confirm|কনফার্মড?)/i, "Confirmed"],
      [/(?:pending|পেন্ডিং)/i, "Pending"]
    ];
    for (const [re, st] of statusPatterns) {
      const m = working.match(re);
      if (m) {
        record.status = st;
        working = stripChunk(working, m.index, m[0].length);
        break;
      }
    }

    // 8. Labeled Customer Name, Address, Note inside single conversational string
    const stopLookahead = "(?=\\s+(?:নাম্বার|নম্বর|ফোন|মোবাইল|ঠিকানা|এড্রেস|লোকেশন|দাম|প্রাইস|ডেলিভারি|ডিসকাউন্ট|স্ট্যাটাস|নোট|কারণ|প্রোডাক্ট|নাম|phone|number|address|price|delivery|discount|status|note|reason|product|name)\\b|[,;\\n]|$)";
    const noteMatch = working.match(new RegExp(`(?:নোট|কারণ|কমেন্ট|note|reason)\\s*(?:হচ্ছে|হলো|[:\\-=])?\\s*(.+?)${stopLookahead}`, "i"));
    if (noteMatch) {
      record.notes = noteMatch[1].trim();
      working = stripChunk(working, noteMatch.index, noteMatch[0].length);
    }
    const addrMatch = working.match(new RegExp(`(?:ঠিকানা|এড্রেস|লোকেশন|এরিয়া|address|location)\\s*(?:হচ্ছে|হলো|[:\\-=])?\\s*(.+?)${stopLookahead}`, "i"));
    if (addrMatch) {
      record.address = addrMatch[1].trim();
      working = stripChunk(working, addrMatch.index, addrMatch[0].length);
    }
    const nameMatch = working.match(new RegExp(`(?:কাস্টমার(?:ের)?\\s*নাম|নাম|customer\\s*name|name)\\s*(?:হচ্ছে|হলো|[:\\-=])?\\s*(.+?)${stopLookahead}`, "i"));
    if (nameMatch) {
      record.customerName = nameMatch[1].trim();
      working = stripChunk(working, nameMatch.index, nameMatch[0].length);
    }

    // 9. Fallback pickup from leftover tokens (standalone 4-digit vs price, leftover note)
    if (!record.phone && options.isQuick) {
      const bare4 = working.match(/\b(\d{4})\b/);
      if (bare4) {
        const num = Number(bare4[1]);
        if (record.price || bare4[1].startsWith("0") || num > 3500 || !/\d/.test(working.replace(bare4[1], ""))) {
          record.phone = bare4[1];
          working = stripChunk(working, bare4.index, bare4[0].length);
        }
      }
    }
    if (!record.price) {
      const barePrice = working.match(/\b(\d{3,5})\b/);
      if (barePrice) {
        record.price = Number(barePrice[1]);
        working = stripChunk(working, barePrice.index, barePrice[0].length);
      }
    }

    // Put remaining meaningful words into note cleanly
    const leftover = working
      .replace(/\b(?:একটা|আর|এবং|হচ্ছে|হলো|করেছি|দিলাম|দিয়েছি|নিয়েছে|টাকা|ডলার|bd)\b|[,;|]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (leftover) {
      if (!record.notes && leftover.length >= 2) {
        record.notes = leftover;
      } else if (record.notes && leftover.length >= 2) {
        record.notes = `${record.notes} | ${leftover}`;
      }
    }

    return sanitizeOrderRecord(record, options);
  }

  // Deterministic Offline / Smart Notepad + Conversational Voice Parser
  function parseLocally(rawText, options = {}) {
    const text = normalizeDigits(rawText).trim();
    if (!text) return [];

    // Split multiple orders if separated by blank lines or ---
    const blocks = text.split(/\n\s*(?:---+|\n)\s*/).map((b) => b.trim()).filter(Boolean);
    const results = [];

    for (const block of blocks) {
      let lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const looksConversational =
        lines.length <= 2 &&
        /(?:নাম্বার|নম্বর|শেষ|দাম|প্রাইস|ডেলিভারি|ডিসকাউন্ট|কনফার্ম|ফলোআপ|ক্যানসেল|অ্যাবানডন|টাকা|ঢাকার\s*(?:ভিতরে|ভেতরে|বাইরে)|last\s*4|confirm|follow\s*up|cancel|abandon|price|discount)/i.test(block);

      if (looksConversational && lines.length === 1 && !block.includes(",")) {
        results.push(extractConversationalFields(block, options));
        continue;
      }

      // If pasted as a single comma-separated line (and not spoken multi-keyword prose)
      if (lines.length === 1 && lines[0].includes(",")) {
        const commaParts = lines[0].split(",").map((p) => p.trim()).filter(Boolean);
        if (commaParts.length >= 3 && commaParts.every((p) => p.length < 48) && !looksConversational) {
          lines = commaParts;
        } else if (looksConversational) {
          results.push(extractConversationalFields(block, options));
          continue;
        }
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

      results.push(sanitizeOrderRecord(record, options));
    }

    return results;
  }

  function getConfiguredKeys(settings) {
    const raw = [
      { slot: 1, key: settings?.geminiKey },
      { slot: 2, key: settings?.geminiKey2 },
      { slot: 3, key: settings?.geminiKey3 },
      { slot: 4, key: settings?.geminiKey4 },
      ...(Array.isArray(settings?.geminiKeys)
        ? settings.geminiKeys.map((k, idx) => ({ slot: idx + 5, key: k }))
        : [])
    ];
    const seen = new Set();
    const list = [];
    for (const item of raw) {
      const clean = String(item.key || "").trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push({ slot: item.slot, label: `Account ${item.slot}`, key: clean });
    }
    return list;
  }

  function isQuotaOrAuthError(err) {
    if (!err) return false;
    const msg = String(err.message || "");
    if (err.status === 429 || err.status === 401 || err.status === 403) return true;
    if (err.status === 400 && /api key|quota|exhausted|billing/i.test(msg)) return true;
    return /quota|rate.?limit|resource.?exhausted|too many requests|exceeded/i.test(msg);
  }

  async function callGeminiModel(apiKey, model, promptText, fetchFn) {
    const doFetch = fetchFn || globalThis.fetch;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await doFetch(endpoint, {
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

  async function discoverAvailableFlashModel(apiKey, fetchFn) {
    const doFetch = fetchFn || globalThis.fetch;
    const cached = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("orderflow_working_model") : null;
    if (cached) return cached;

    const res = await doFetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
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
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem("orderflow_working_model", cleanName);
    return cleanName;
  }

  async function generateWithFallback(apiKey, preferredModel, promptText, fetchFn, singleModelOnly = false) {
    const candidates = singleModelOnly
      ? [preferredModel || "gemini-3.8-flash"]
      : Array.from(new Set([preferredModel, ...FALLBACK_MODELS].filter(Boolean)));
    let lastErr = null;

    for (const model of candidates) {
      try {
        const text = await callGeminiModel(apiKey, model, promptText, fetchFn);
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem("orderflow_working_model", model);
        return { text, modelUsed: model };
      } catch (err) {
        lastErr = err;
        // Stop probing more models on this key if quota exhausted (429) or auth invalid (401/403/invalid key)
        if (isQuotaOrAuthError(err)) throw err;
      }
    }

    if (!singleModelOnly) {
      const discovered = await discoverAvailableFlashModel(apiKey, fetchFn);
      if (discovered && !candidates.includes(discovered)) {
        const text = await callGeminiModel(apiKey, discovered, promptText, fetchFn);
        return { text, modelUsed: discovered };
      }
    }

    throw lastErr || new Error("Gemini API request failed");
  }

  async function generateAcrossAccounts(settings, promptText, options = {}) {
    const keys = getConfiguredKeys(settings);
    if (!keys.length) throw new Error("No Gemini API key set");

    const now = Date.now();
    // Order non-cooled keys first, then expired/cooled keys by earliest expiry
    const orderedKeys = [...keys].sort((a, b) => {
      const coolA = (keyCooldowns.get(a.key) || 0) > now ? keyCooldowns.get(a.key) : 0;
      const coolB = (keyCooldowns.get(b.key) || 0) > now ? keyCooldowns.get(b.key) : 0;
      if (coolA !== coolB) return coolA - coolB;
      return a.slot - b.slot;
    });

    const preferredModel = settings?.geminiModel || "gemini-3.8-flash";
    const fetchFn = options.fetchFn;
    const errors = [];
    const rotatedFrom = [];

    // Pass 1: Try preferred model (or per-key supported model) across every Account key
    for (const k of orderedKeys) {
      try {
        const res = await generateWithFallback(k.key, preferredModel, promptText, fetchFn, false);
        keyCooldowns.delete(k.key);
        lastActiveKeyInfo = {
          slot: k.slot,
          label: k.label,
          modelUsed: res.modelUsed,
          rotatedFrom: [...rotatedFrom]
        };
        return { ...res, keySlot: k.slot, keyLabel: k.label, rotatedFrom };
      } catch (err) {
        errors.push(`${k.label}: ${err.message}`);
        rotatedFrom.push(k.slot);
        if (isQuotaOrAuthError(err)) {
          const ttl = err.status === 429 ? 2 * 60 * 1000 : 10 * 60 * 1000;
          keyCooldowns.set(k.key, Date.now() + ttl);
        }
      }
    }

    throw new Error(errors.join(" | ") || "All Gemini API accounts failed");
  }

  async function parseOrders(rawText, settings, options = {}) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed) throw new Error("Please speak or paste order text first.");

    const keys = getConfiguredKeys(settings);
    if (!keys.length) {
      return {
        orders: parseLocally(trimmed, options),
        engine: "Smart Local Parser (No Gemini Key set)"
      };
    }

    const modeHint = options.mode === "quick_express"
      ? "Context: Quick Express Log (phone/last 4 digits + status + note; price may be 0 if omitted)."
      : options.mode === "quick_detailed"
        ? `Context: Quick Add Order (if only last 4 digits spoken like "4567", use phone "****4567" and customerName "Customer ••4567" unless name is given). Default inside Dhaka fee: ${Number(options.insideFee) || 60}, outside Dhaka fee: ${Number(options.outsideFee) || 120}.`
        : `Context: Full Order Entry. Default inside Dhaka fee: ${Number(options.insideFee) || 60}, outside Dhaka fee: ${Number(options.outsideFee) || 120}.`;

    const prompt = `You are a structured data extractor for a Bangladeshi e-commerce call center selling hair & beard trimmers.
Convert the following unordered voice-dictated, story-like, Banglish/Bengali/English text OR structured notepad text into a JSON array of order objects.
Fields inside voice/spoken input can appear in ANY order (for example: price first, then phone or last 4 digits, then status, then name, then address, then notes).
${modeHint}

Rules:
- Convert Bengali digits (০১২৩৪৫৬৭৮৯) and spoken number words (e.g. "দেড় হাজার"=1500, "বারোশো"=1200) to standard English numbers.
- If a full Bangladesh phone number (01XXXXXXXXX) is present, keep it normalized; if ONLY last 4 digits are mentioned, put "****XXXX" in "phone" and "Customer ••XXXX" in "customerName" unless a real name is given.
- Delivery fee rule: Inside Dhaka is ${Number(options.insideFee) || 60} ("ঢাকার ভিতরে"/"inside"/Dhaka areas), Outside Dhaka is ${Number(options.outsideFee) || 120} ("ঢাকার বাইরে"/"outside"/other districts) unless an explicit fee is stated.
- Map status strictly to one of: "Pending", "FollowUp", "Confirmed", "ReadyToShip", "Cancelled", "Abandoned".
  (Examples: "কনফার্ম"/"ok"/"done" -> "Confirmed", "ফলোআপ"/"পরে কল" -> "FollowUp", "অর্ধেক"/"অ্যাবানডনড"/"abandoned" -> "Abandoned", "ক্যানসেল"/"বাতিল" -> "Cancelled", "রেডি"/"শিপ" -> "ReadyToShip").
- If discount is "nai", "no", "0", or omitted, set discount to 0.
- Set regularCustomer to true if regular, repeat, VIP, পুরানো, or রেগুলার is mentioned.
- Set abandonedConverted to true only if recovered from abandoned / abandoned bonus / অ্যাবানডনড থেকে কনফার্ম is mentioned.
- Put any extra remarks, cancellation reasons, or follow-up instructions cleanly into "notes".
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
    "abandonedConverted": boolean,
    "notes": "string"
  }
]

INPUT TEXT:
"""
${trimmed}
"""`;

    try {
      const { text, modelUsed, keySlot, keyLabel, rotatedFrom } = await generateAcrossAccounts(settings, prompt, options);
      const cleanedJson = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();
      const parsed = JSON.parse(cleanedJson);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const failoverTag = rotatedFrom.length ? `, failover from Account ${rotatedFrom.join(",")}` : "";
      return {
        orders: arr.map((item) => sanitizeOrderRecord(item, options)),
        engine: `Gemini AI (${keyLabel} • ${modelUsed}${failoverTag})`,
        keySlot,
        modelUsed
      };
    } catch (err) {
      const localOrders = parseLocally(trimmed, options);
      return {
        orders: localOrders,
        engine: `Smart Local Parser (Gemini fallback: ${err.message})`
      };
    }
  }

  async function testConnection(apiKey, preferredModel, options = {}) {
    if (!apiKey || !apiKey.trim()) throw new Error("Enter a Gemini API Key first.");
    const { text, modelUsed } = await generateWithFallback(
      apiKey.trim(),
      preferredModel || "gemini-3.8-flash",
      'Return JSON: {"ok": true, "message": "connected"}',
      options.fetchFn
    );
    return { modelUsed, reply: text };
  }

  async function testAllConnections(settings, options = {}) {
    const keys = getConfiguredKeys(settings);
    if (!keys.length) throw new Error("Enter at least one Gemini API Key first.");
    const preferredModel = settings?.geminiModel || "gemini-3.8-flash";
    const results = [];
    let okCount = 0;

    for (const k of keys) {
      try {
        const res = await testConnection(k.key, preferredModel, options);
        keyCooldowns.delete(k.key);
        okCount++;
        results.push({ slot: k.slot, label: k.label, ok: true, modelUsed: res.modelUsed });
      } catch (err) {
        results.push({
          slot: k.slot,
          label: k.label,
          ok: false,
          quotaLimited: err.status === 429,
          error: err.message
        });
      }
    }
    return { okCount, totalCount: keys.length, results };
  }

  function clearKeyCooldowns() {
    keyCooldowns.clear();
    lastActiveKeyInfo = null;
  }

  function getLastActiveKeyInfo() {
    return lastActiveKeyInfo;
  }

  return {
    parseOrders,
    parseLocally,
    testConnection,
    testAllConnections,
    getConfiguredKeys,
    clearKeyCooldowns,
    getLastActiveKeyInfo,
    normalizePhone,
    normalizeStatus,
    normalizeDigits
  };
})();
