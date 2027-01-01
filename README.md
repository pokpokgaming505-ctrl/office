# OrderFlow Desk — Personal Call-Center Order Tracker

একজন কল সেন্টার / ফানেল এমপ্লয়ির ব্যক্তিগত অর্ডার হিসাব, Regular কাস্টমার ট্র্যাকিং, ডিসকাউন্ট, ফলোআপ, অ্যাবানডনড অর্ডার, AI Notepad Quick-Entry এবং PDF সামারি রিপোর্টের জন্য তৈরি ক্লিন ও মোবাইল-ফ্রেন্ডলি (Google Pixel + Desktop) কন্ট্রোল প্যানেল।

---

## ১. GitHub-এ হোস্ট করার নিয়ম (GitHub Pages)

1. আপনার GitHub অ্যাকাউন্টে একটি নতুন Repository খুলুন (যেমন `orderflow-desk`)।
2. এই ফোল্ডারের সব ফাইল (`index.html`, `styles.css`, `config.js`, `app.js`, `ai-parser.js`, `sync.js`, `pdf-export.js`) ওই Repository-তে আপলোড/Push করুন।
3. Repository-এর **Settings → Pages → Build and deployment** এ গিয়ে:
   - Source: **Deploy from a branch**
   - Branch: **`main`** ও Folder: **`/ (root)`** সিলেক্ট করে **Save** দিন।
4. ১–২ মিনিট পর আপনার নিজের লিংক তৈরি হয়ে যাবে: `https://your-username.github.io/orderflow-desk/`

---

## ২. Gemini Free API Key কোথায় বসাবেন?

আপনার Google Pixel ফোনের ফ্রি Google অ্যাকাউন্ট দিয়েই [Google AI Studio](https://aistudio.google.com/apikey) থেকে **বিনামূল্যে Gemini API Key** নিতে পারবেন (কোনো কার্ড লাগে না)।

### Option A (সবচেয়ে নিরাপদ — Public Repo হলে এটি ব্যবহার করুন):
- ওয়েবসাইটটি ওপেন করে উপরের ডানদিকে **Settings (⚙️)** আইকনে ক্লিক করুন।
- **Gemini Free API Key** ঘরে Key পেস্ট করে **Test AI** ও **Save Settings** চাপুন।
- *(Public GitHub Repo-তে সরাসরি কোডের ভিতর API Key রাখলে Google নিরাপত্তার জন্য Key অটোমেটিক ব্লক করে দেয়, তাই Public Repo হলে Settings থেকে বসানোই সবচেয়ে ভালো!)*

### Option B (কোডের ফাইলে বসাতে চাইলে — Private Repo / Local হলে):
- **`config.js`** ফাইলের **৫ নম্বর লাইনে (Line 5)** গিয়ে `GEMINI_API_KEY: ""` এর কোটেশনের ভিতরে আপনার Key বসিয়ে সেভ করুন:
  ```js
  GEMINI_API_KEY: "AIzaSy...", // <-- LINE 5
  ```

---

## ৩. Zero-Knowledge সিকিউরিটি (Public GitHub Repo থেকেও ১০০% নিরাপদ)

এই অ্যাপের Public GitHub Repo-তে **কোনো কাস্টমার ডেটা, ফোন নাম্বার, API Key বা GitHub Token থাকে না**। আপনার সব তথ্য নিরাপদ রাখতে নিচের ৫টি সিকিউরিটি লেয়ার দেওয়া আছে:

1. **AES-256-GCM End-to-End Encryption (E2EE):**
   - উপরের **`🔓 Unprotected`** বা **`🛡️ Security`** বাটনে ক্লিক করে একটি **Master Passkey** সেট করুন।
   - আপনার সব অর্ডার, নোট, দাম, ডিসকাউন্ট, টেম্পলেট, API Key ও Token ব্রাউজারের ভেতরেই **AES-256-GCM (PBKDF2 210,000 iterations)** দিয়ে এনক্রিপ্ট হয়।
   - GitHub-এ Sync করলে (Secret Gist বা Private Repo) সেখানেও **শুধুমাত্র এনক্রিপ্টেড সাইফারটেক্সট (`ORDERFLOW_E2E_V1`)** জমা হয় — আপনার Passkey ছাড়া কেউ একটা অক্ষরও পড়তে পারবে না!
2. **অফিস PC ↔ Google Pixel এক-কোড লগইন (`OFV1... Setup Key`):**
   - আপনার **Google Pixel** ফোনে একবার GitHub Token + Secret Gist + Gemini Key + Master Passkey সেট করুন।
   - এরপর Security পপআপ থেকে **`🔑 Generate & Copy Setup Key`** চাপলে একটি এনক্রিপ্টেড `OFV1...` কোড তৈরি হবে (Passkey ছাড়া এটি অন্য কারো কাছে মূল্যহীন)।
   - অফিস পিসিতে Public GitHub Pages লিংক খুলে **`🔒 Lock → Office PC Login`**-এ গিয়ে ওই `OFV1...` কোড + Master Passkey দিন — সাথে সাথেই Pixel-এর সব অর্ডার অফিস পিসিতে চলে আসবে!
3. **Office PC Session-Only Mode (জিরো লোকাল সেভ):**
   - অফিস পিসিতে লগইনের সময় **`Session-Only`** টিক রাখলে ব্রাউজারের `localStorage`-এ কোনো অর্ডার, Key বা Token সেভ হবে না — শুধু RAM-এ থাকবে এবং ট্যাব বন্ধ করলে বা **`Clear PC`** চাপলে ১০০% মুছে যাবে।
4. **তাৎক্ষণিক প্যানিক লক (`🔒 Lock` বা `Esc` ২ বার):**
   - পাশে কেউ চলে এলে সাথে সাথে **`🔒 Lock`** চাপুন অথবা কিবোর্ডে পরপর **২ বার `Esc`** চাপুন — স্ক্রিন ও সব ডেটা সাথে সাথে লুকিয়ে নিরপেক্ষ **"Workspace Locked"** স্ক্রিন চলে আসবে।
5. **Inactivity Auto-Lock:**
   - ২/৫/১০/১৫ মিনিট কাজ না করলে অ্যাপ নিজেই লক হয়ে যাবে।

*(দ্রষ্টব্য: `config.js` ফাইলে Public Repo অবস্থায় কোনোদিন Key বা Token লিখবেন না; সবসময় অ্যাপের Settings/Security থেকেই সেট করুন।)*

---

## ৪. অফিস PC থেকে Google Pixel সিঙ্ক সেটআপ (ধাপে ধাপে)

1. আপনার ফ্রি GitHub অ্যাকাউন্টে `gist` পারমিশনসহ একটি Personal Access Token তৈরি করুন: [Create Token](https://github.com/settings/tokens/new?scopes=gist&description=OrderFlowSync)
2. অ্যাপের **`🛡️ Security`** খুলে **Master Passkey** সেট করুন (**Personal Device** সিলেক্ট করে Save করুন)।
3. **Settings (⚙️)** খুলে `GitHub Secret Gist` সিলেক্ট করুন → Token পেস্ট করুন → **`+ Auto-Create Secret Gist`** → **Save Settings**।
4. এরপর **`🛡️ Security → Generate & Copy Setup Key`** দিয়ে `OFV1...` কোডটি নিজের নিরাপদ স্থানে রাখুন এবং অফিস পিসির ব্রাউজারে **Office PC Login (Session-Only)** দিয়ে ব্যবহার করুন।

---

## ৫. Notepad Quick-Entry (AI Paste) ফরম্যাট

নিচের যেকোনো ফরম্যাটে নোটপ্যাড থেকে পেস্ট করলেই AI (অথবা অফলাইন স্মার্ট পার্সার) সব ঘর অটোমেটিক বসিয়ে দিবে:

```text
Rahim Mia
House 12, Mirpur 10, Dhaka
01712345678
1250
60
100
Confirmed
Vintage T9 Trimmer, Regular customer
```

---

## ৫. Quick Add (`⚡ Quick Add`), রেটিং, নোট টেম্পলেট ও সার্চ
- ড্যাশবোর্ডের **`⚡ Quick Add`** বাটনে ক্লিক করে মাত্র কয়েক সেকেন্ডে অর্ডার সেভ করতে পারবেন:
  - ফোনের **শেষ ৪ ডিজিট** (`4567` দিয়ে সেভ করলে Search বক্সে `4567` বা `৪৫৬৭` লিখেই খুঁজে পাবেন)
  - স্ট্যাটাস (**Confirm / Follow Up / Cancel**)
  - কাস্টমার ধরন (**New / Regular ★**)
  - **Customer Rating (৪টি লেভেল):** `100% Best` (সবুজ), `75% Good` (টিল), `50% Avg` (কমলা), `25% Worst` (লাল)
  - লোকেশন (**Inside Dhaka ৳60 / Outside Dhaka ৳120**)
  - **Price Templates & Discount:** ডিফল্ট `৳1,000`, `৳1,250`, `৳1,500` টেম্পলেট থাকে এবং **`+ New Template`** দিয়ে নতুন দামের টেম্পলেট সেভ করা যায়। পাশাপাশি ডিসকাউন্টের ঘরও আছে।
  - **Note & Reason Templates:** কেন ক্যানসেল/ফলোআপ বা কেন ডিসকাউন্ট দেওয়া হয়েছে তার জন্য ডিফল্ট নোট টেম্পলেট থাকে এবং **`+ New Note`** দিয়ে নিজের মতো কারণ/নোট টেম্পলেট সেভ করে এক ক্লিকেই বসানো যায়।
- Save চাপার সাথে সাথেই অর্ডারটি মূল টেবিলে যোগ হয় (প্রয়োজনে পরে Edit বাটন থেকে পুরো ঠিকানা/নাম্বার যোগ করতে পারবেন)।

---

## ৬. PDF Summary Page Rules
- **Today** → ১ পেইজ (1 A4 Page)
- **Last 7 Days** → ১ পেইজ (1 A4 Page)
- **Last 30 Days** → ২ পেইজ (2 A4 Pages)
- **Last 3 Months** → ৩ পেইজ (3 A4 Pages)
