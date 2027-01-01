// End-to-End AES-256-GCM Encryption & Vault Security (Zero-Knowledge Client-Side)
window.OrderSecurity = (() => {
  const ENVELOPE_FORMAT = "ORDERFLOW_E2E_V1";
  const SETUP_PREFIX = "OFV1.";
  const PBKDF2_ITERATIONS = 210000;

  function getSubtle() {
    const c = globalThis.crypto;
    if (!c || !c.subtle) {
      throw new Error("Web Crypto API is unavailable. Please open this app over HTTPS (GitHub Pages) or localhost.");
    }
    return c;
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function bytesToBase64Url(bytes) {
    return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function base64UrlToBytes(str) {
    let b64 = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    return base64ToBytes(b64);
  }

  async function deriveAesKey(passphrase, saltBytes, usages) {
    const pass = String(passphrase || "");
    if (pass.length < 4) {
      throw new Error("Master Passkey must be at least 4 characters.");
    }
    const c = getSubtle();
    const keyMaterial = await c.subtle.importKey(
      "raw",
      new TextEncoder().encode(pass),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return c.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations: PBKDF2_ITERATIONS,
        hash: "SHA-256"
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      usages
    );
  }

  function isEncryptedEnvelope(obj) {
    return Boolean(
      obj &&
        typeof obj === "object" &&
        obj.format === ENVELOPE_FORMAT &&
        typeof obj.salt === "string" &&
        typeof obj.iv === "string" &&
        typeof obj.ciphertext === "string"
    );
  }

  async function encryptJson(dataObj, passphrase) {
    const c = getSubtle();
    const salt = c.getRandomValues(new Uint8Array(16));
    const iv = c.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(passphrase, salt, ["encrypt"]);
    const encoded = new TextEncoder().encode(JSON.stringify(dataObj));
    const cipherBuf = await c.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);

    return {
      format: ENVELOPE_FORMAT,
      v: 1,
      kdf: "PBKDF2-SHA256",
      iter: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf))
    };
  }

  async function decryptJson(envelope, passphrase) {
    if (!isEncryptedEnvelope(envelope)) {
      throw new Error("Invalid encrypted vault format.");
    }
    const c = getSubtle();
    const salt = base64ToBytes(envelope.salt);
    const iv = base64ToBytes(envelope.iv);
    const cipherBytes = base64ToBytes(envelope.ciphertext);

    const iterations = Number(envelope.iter) || PBKDF2_ITERATIONS;
    const keyMaterial = await c.subtle.importKey(
      "raw",
      new TextEncoder().encode(String(passphrase || "")),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    const key = await c.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations,
        hash: "SHA-256"
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );

    try {
      const plainBuf = await c.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
      const text = new TextDecoder().decode(plainBuf);
      return JSON.parse(text);
    } catch {
      throw new Error("Incorrect Master Passkey or corrupted encrypted data.");
    }
  }

  async function encryptSetupCode(bundleObj, passphrase) {
    const envelope = await encryptJson(bundleObj, passphrase);
    const jsonBytes = new TextEncoder().encode(JSON.stringify(envelope));
    return SETUP_PREFIX + bytesToBase64Url(jsonBytes);
  }

  async function decryptSetupCode(codeStr, passphrase) {
    const clean = String(codeStr || "").trim();
    if (!clean.startsWith(SETUP_PREFIX)) {
      throw new Error("Invalid Setup Key format (must start with OFV1.).");
    }
    const b64 = clean.slice(SETUP_PREFIX.length);
    const envelopeText = new TextDecoder().decode(base64UrlToBytes(b64));
    const envelope = JSON.parse(envelopeText);
    return decryptJson(envelope, passphrase);
  }

  return {
    ENVELOPE_FORMAT,
    SETUP_PREFIX,
    isEncryptedEnvelope,
    encryptJson,
    decryptJson,
    encryptSetupCode,
    decryptSetupCode
  };
})();
