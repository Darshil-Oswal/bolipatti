# BoliPatti — Live Demo Walkthrough Script (2 Minutes 40 Seconds)

**Target Timing:** `0:00 – 2:40` (20s safety margin under 3:00 limit)  
**URL:** `https://bolipatti.vercel.app/` (or zero-key local Docker at `http://localhost:3000`)  
**Browser:** Google Chrome (with microphone permitted; keep `New Deal` / `Type or edit` as 1-tap backup if venue WiFi restricts Web Speech)

---

### **0:00 – 0:20 | Hook & Problem**
**On Screen:** `Speak` tab (mobile-width frame), TopBar showing `HI | MR | EN` and `Local Mode`.  
**Say:**
> "In India, 80 to 100 million smartphone-ready painters, electricians, and plumbers still finalize jobs verbally. When extras or mid-job cash advances (`kharchi`) get mixed up, workers lose money — and earn zero formal proof of income. Meet **BoliPatti**: a voice-first micro-contract, bill maker, and offline income vault running 100% locally with zero API keys."

---

### **0:20 – 0:55 | Speak Deal & 1-Question Quick Check**
**Action:**
1. Keep language on `HI` (or switch to `MR`).
2. Tap the central emerald **Mic Orb** and speak:
   > *"वॉल पेंटिंग का काम 5000 एडवांस 25000 का कुल काम, Sunday tak"*  
   *(Backup: tap **`New Deal`** chip or **`Type or edit`** to parse instantly.)*
3. Wait 2.5s (or tap orb to finish) -> **Quick Check** modal opens and speaks aloud: *"Paint ka kharcha kaun dega?"*
4. Tap **`Client Pays`** chip (or answer *"Client dega"* via mini-mic), then tap **`Lock & Send on WhatsApp`**.

**Say:**
> "Notice how BoliPatti captures Hinglish or Devanagari continuously without cutting off mid-pause, separates the Rs. 5,000 advance from the Rs. 25,000 total, asks one quick spoken question for material responsibility, and locks a tamper-evident SHA-256 receipt."

---

### **0:55 – 1:25 | Agreement Tab & Executive Agreement PDF**
**Action:**
1. Tap the **`Agreement`** tab at the top of the receipt card.
2. Briefly point out `Agreement Locked` timestamp, inline **Customer Name** / **Worker UPI** pills, optional `+ Add Material`, and the 4 **Standard Terms & Conditions** clauses.
3. Click **`Download Agreement PDF`** and flash the opened PDF briefly.

**Say:**
> "Here is the locked **Work Agreement** — editable customer and worker UPI pills, clear scope, and 4 plain-language clauses protecting both sides, exportable in one click as an executive A4 Agreement PDF."

---

### **1:25 – 1:55 | Mid-Job Updates & Final Bill PDF with Live UPI QR**
**Action:**
1. Switch to **`Final Bill`** tab.
2. Tap **`Add Extra Work (Voice/Type)`** -> speak or type: *"Bahar ka darwaza paint karne bola इसलिए 4000 और ऐड करो"* -> watch **Total** jump to `₹29,000` (advance stays `₹5,000`!).
3. Tap **`Log Kharchi / Advance`** -> speak or type: *"2000 खर्ची मिला"* -> watch **Advance** update to `₹7,000` and **Net Balance Due** drop cleanly to `₹22,000`.
4. Tap **`10s Audio Summary`** briefly (optional), show the scannable **`QRCodeSVG`**, click **`Download Final Bill PDF`** (open PDF to show the embedded PNG UPI QR code with *"Scan with GPay / PhonePe / Paytm"*), and mention **`Send PDF & Message on WhatsApp`**.

**Say:**
> "Mid-job, workers never confuse extra work with cash kharchi — BoliPatti keeps them strictly separated, updates the SHA-256 digest, plays a 10-second audio bill summary, and embeds a live scannable UPI QR code right inside the Final Bill PDF ready for WhatsApp."

---

### **1:55 – 2:20 | Proof of Work Tab & Photo Report PDF**
**Action:**
1. Switch to the **`Proof`** tab (`Proof of Work & Audit Vault`).
2. Click **`Load Sample Photo`** once (shows canvas completion snapshot compressed <=800px JPEG 0.72), toggle tag (`Completed`), point to the full 64-char **SHA-256** digest and **Full Itemized Timeline Log**.
3. Click **`Download Proof of Work PDF`** and briefly flash the 2x2 photo report PDF.

**Say:**
> "Before final payment, the worker attaches up to 4 offline-compressed Before/In-Progress/Completed site photos, logs a chronological audit trail, and downloads a **Proof of Work PDF** so the homeowner signs off with complete confidence."

---

### **2:20 – 2:40 | Offline Vault Voice Query & Close**
**Action:**
1. Tap **`Vault`** in bottom navigation.
2. Tap **`Ask: "Kitna baaki hai?"`** pill (or quick query chip) -> hear spoken summary and see pending jobs filtered.
3. Click **`Export Proof-of-Income PDF`**.

**Say:**
> "Every confirmed receipt builds **My Vault** automatically in offline IndexedDB. Workers ask *'Kitna baaki hai?'* by voice and export a verified **Proof-of-Income Statement PDF** anytime — running zero-key out of the box in Docker and live on Vercel. Voice in 15 seconds, proof forever. Thank you!"
