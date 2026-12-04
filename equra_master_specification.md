# EQURA - Master System Specification

**Project:** Equra (P2P Skill & Time Swap Ecosystem)
**Currency:** Quil (EQ)
**Target Execution:** Zero-Cost / Open Source / Free-Tier Cloud Architecture
**Audience:** AI Coding Assistant (Zero-to-Hero Implementation Guide)

## 1. Core Architecture & Tech Stack (Zero-Cost Focus)

* **Frontend (Web):** Next.js (React) - Hosted on Vercel (Free Tier).

* **Frontend (Mobile):** Kotlin / Jetpack Compose for Android native.

* **Backend / API:** Go (Fiber or Gin) or Rust (Actix/Axum) for high concurrency and memory safety. Hosted on Render, Railway, or Fly.io (Free Tiers).

* **Database (Relational):** PostgreSQL (Supabase or Neon Free Tier).

* **Database (State/Cache):** Redis (Upstash Free Tier) for WebRTC signaling and active study rooms.

* **Video / Audio (WebRTC):** LiveKit (Open Source deployed on a micro-VPS or free-tier instance) or Mediasoup.

* **Cryptographic Hashing:** BLAKE3 (Native Go/Rust libraries - zero cost).

* **Identity Verification:** Free Turkish Government API (NVI / Mernis SOAP API) for instant TCKN (National ID) matching.

## 2. Tokenomics & Wallet Engine (The Shadow Ledger)

The platform operates on a single UI currency called "Quil" (EQ), but the backend strictly enforces a 3-tier segregated state to prevent chargeback fraud and liquidity drains.

### 2.1 Balance Segregation (Strict DB Rules)

* `purchased_balance`: Bought via fiat. **NEVER withdrawable**. Used only to buy services inside Equra.

* `earned_balance`: Earned by teaching/selling. Withdrawable to fiat after a rolling cooldown (UTXO-style).

* `promo_balance`: Airdropped by the system. **NEVER withdrawable**.

### 2.2 BLAKE3 Cryptographic Ledger (Append-Only)

* Do NOT store balances as a simple mutable integer.

* Use an Event Ledger (Append-Only Table). Every transaction creates a new row.

* **Chaining:** `Current_Row_Hash = BLAKE3(Previous_Row_Hash + Transaction_Amount + Timestamp + Wallet_ID)`.

* If a malicious actor alters a database row, the BLAKE3 chain breaks, and the system automatically freezes the wallet.

### 2.3 Rolling Cooldown & UTXO Logic

* When User A pays User B 50 Quils, a new entry is created in User B's ledger.

* Status: `PENDING`. Unlock Date: `Timestamp + 7 Days`.

* Only after the unlock date does the balance become `AVAILABLE` for fiat withdrawal.

* *Exception:* If User B wants to spend this balance *inside* the platform (e.g., to buy a course), the cooldown is bypassed.

## 3. Disintermediation Prevention (Product-Led Hooks)

Do not rely solely on banning users. Keep them in the platform via superior built-in tools.

* **Collaborative IDE:** Implement WebAssembly (Wasm) based execution in the browser. Use `Pyodide` for Python and WebContainers (StackBlitz API) for JS/Node. Zero server compute cost, 100% secure client-side execution. Sync via CRDTs (Yjs or Automerge).

* **Shared Whiteboard:** Integrate `Excalidraw` (MIT License, zero cost) as a React component. Sync strokes via WebSockets.

* **NLP Chat Filter:** Implement a lightweight, rule-based Regex/NLP filter in the text chat to detect keywords like "IBAN", "Zoom", "WhatsApp". Use a 3-Strike rule (1. Soft flag, 2. Warning message, 3. Account review).

## 4. Growth & Cold Start Mechanics

* **Airdrop (The Icebreaker):** First 1,000 users who verify via the NVI (National ID) API receive 20 `promo_balance` Quils. This prevents Sybil attacks and bot farming.

* **Study Together (Pomodoro) Rooms:** 24/7 virtual rooms. Lock video to very low FPS/resolution (to save WebRTC bandwidth) or use avatar-only + Lofi audio. Include an "Ask a Tutor" button in these rooms to funnel free traffic into the paid Quil ecosystem.

* **Gamification:** Users earn "Focus Badges" in study rooms. These badges increase their algorithmic weight in the peer-review system.

## 5. Pricing Engine & Peer-Review

* **Tiered Pricing:** Level 1 (Rookie) tutors have a hard cap on their hourly Quil rate. Pro/Elite tutors (Level 2+) unlock unrestricted pricing.

* **Weighted Reviews (PageRank style):** A 5-star review from a user who has spent 5,000 Quils carries 10x more weight than a review from a new account. Prevents astroturfing.

* **Conversion-Driven Ranking:** The search algorithm tracks the (Profile Views) vs. (Purchased Sessions) ratio. If a tutor sets a high price but gets no sales (low conversion), they are downranked automatically.

## 6. Localization & i18n (Bilingual Support)

The platform must be natively bilingual from Day 1 to support both the local Turkish market and global expansion.

* **Supported Languages:** English (EN) as default, Turkish (TR) as secondary.
* **Frontend Implementation:** Use `next-i18next` (or Next.js 13+ App Router native i18n) for Web, and standard XML `strings.xml` resources for Android. Hardcoded UI texts are strictly prohibited.
* **Database Design:** Ensure dynamic content (like Categories, Sub-categories, and Badges) in the PostgreSQL database use JSONB or translation keys (e.g., `{"en": "Mathematics", "tr": "Matematik"}`) rather than flat strings.

## 7. Development Phases (Zero-to-Hero)

* **Phase 1: DB, Identity & i18n:** Setup PostgreSQL schema with BLAKE3 ledger logic and multi-language JSONB structures. Implement NVI SOAP API verification and frontend translation routing.

* **Phase 2: Economy Core:** Build the Escrow engine, UTXO cooldown mechanics, and dynamic spread (10-25% commission) logic.

* **Phase 3: Real-Time Workspace:** Integrate Excalidraw, WebRTC (LiveKit) for 1v1 calls, and Pyodide for the browser IDE.

* **Phase 4: Social / Top of Funnel:** Build Pomodoro rooms and the algorithmic search/ranking engine.

---

## 8. Güncel ürün kararları — 4 Aralık 2026

Bu ek, ilk şartnameyi korur. Çakışan maddelerde bu bölüm geçerlidir. “Öneri” ve “Açık” olarak işaretlenen maddeler geliştirme varsayımı veya karar gerektiren konulardır.

### 8.1 Ürün ve erişim

- Equra, her yaştan katılımcıya açık bir akran öğrenme pazarıdır. Aynı hesapla ders alınabilir, ders verilebilir, video eğitim ve cheatsheet satılabilir.
- Kimlik doğrulaması Didit üzerinden yapılır. Üst çubukta doğrulanmamış kullanıcıya doğrulamaya yönlendiren bildirim gösterilir. Çalışma odasına giriş, sohbet ve odanın sunduğu kamera ve mikrofon özellikleri için sırf KYC durumu nedeniyle engel uygulanmaz. Yaşa uygun iletişim izinleri ayrıca tanımlanır.
- KYC, EQ yükleme ve ücretli satın alma öncesinde zorunludur. Ücretli ilan ve nakit çekim için de doğrulama öngörülür. Aynı doğrulanmış kimlik ikinci hesaba bağlanamaz. İlk 1.000 doğrulanmış kimliğe 20 promosyon EQ birer kez verilir.
- Açık — Doğrulanmamış kullanıcı rezervasyon öncesi mini sohbet başlatabilir mi?
- Açık — Çocuk hesaplarında yaş belirleme, gerektiğinde veli onayı, özel mesajlar, bire bir ders, kamera/mikrofon, yayınlama ve mali işlemler için izin matrisi oluşturulacak. Ürünün her yaştan katılımcıya açıklığı, tüm hesapların aynı işlem izinlerine sahip olduğu anlamına gelmez. İlgili kurallar açılış öncesinde doğrulanacak.
- Öneri — Açık odalarda susturma, engelleme ve bildirim araçları ilk betada bulunur.

### 8.2 Canlı ders ve itibar

1. Öğrenci ders talebi gönderir. EQ emanete alınmadan önce kısa bir sohbet açılır. Öğrenci ihtiyacını, eğitmen de anlatılacak konuyu belirtir.
2. Taraflar kapsamı, saati, süreyi ve ücreti onaylar. EQ emanete alınır ve rezervasyon kesinleşir.
3. Ders onaylanıp emanet serbest bırakıldığında satıcının net kazancı doğar. İçeride hemen kullanılabilir. Nakit çekim için yedi günlük süre bu anda başlar.
4. Öğrenci eğitmeni, eğitmen öğrenciyi birer kez puanlayabilir. İki taraf da değerlendirdiğinde veya değerlendirme süresi dolduğunda gönderilen puanlar yayımlanır. Aynı profilde öğrenci ve eğitmen puanları ayrı hesaplanır.

Öneri — Ders brief'inin onaylı özeti rezervasyona bağlı tutulur. İki tarafın katılımı kayıtlıysa, öğrenci onayı veya 24 saat boyunca itiraz gelmemesiyle ödeme serbest bırakılır. İtirazda emanet incelemeye alınır. Önerilen iptal modeli, öğrencinin 24 saat veya daha erken iptalinde tam iade, son 24 saatte iptalinde %50 eğitmen payı ve eğitmen iptalinde tam iadedir. Katılım belirsizse manuel inceleme uygulanır. İptal, gelmeme, itiraz ve değerlendirme süreleri ürün kararıyla kesinleşir.

### 8.3 İçerik pazarı ve keşif

- Hazır video eğitim ve cheatsheet EQ karşılığında satılır. Satın alınan içerik alıcının kütüphanesine eklenir. Doğrulanmış alıcı her ürünü bir kez puanlayabilir. Ürün puanı ilgili üründe görünür ve canlı ders puanına eklenmez. Ürün alışverişi öğrenci puanı üretmez.
- Eğitimler artan fiyata veya eğitmen puanına göre sıralanabilir. Ücretli öne çıkarma ürün fikri olarak açıktır. Öneri — Sponsorlu ilanlar etiketli alanda gösterilir.
- Görev rozetleri ölçülebilir başarıları gösterir. Örnekler, STEM alanında 20 ders verip eğitmen puanını 4'ün üzerinde tutmak, 40 ders alıp öğrenci puanını 4,5'in üzerinde tutmak ve 100 cheatsheet edinmektir. Rozet, alıcının fiyat değerlendirmesini etkileyebilir. Rozetin otomatik fiyat artışı, arama ağırlığı veya yorum ağırlığı üretmesi ayrıca kararlaştırılır.
- Açık — Video ve cheatsheet için erişim teslimi, iade şartları ve iade sonrası satıcı bakiyesi politikası.

### 8.4 Çalışma odaları

- Birden çok zamanlamalı Pomodoro odası ve bir serbest Study Together odası bulunur. Örnek döngüler mola/çalışma sırasıyla 15/45 ve 30/90 dakikadır. Odalarda katılımcı değerlendirmesi yapılmaz.
- Molada sesli sohbet açılır. Kamera isteğe bağlıdır. Kullanıcı kişisel listeden lo-fi parçası seçebilir veya ortak yayına katılabilir. Ortak yayında oda listesi sırayla çalar.
- Öneri — Ortak zaman çizelgesi ve müzik medya oturumundan bağımsız çalışır. LiveKit bağlantısı kamera veya mola sesi kullanıldığı sırada açılır. Mola sonunda ses bağlantısı kapanır. Oda deneyimi medya kotası dolduğunda sayaç, müzik ve yazılı sohbetle devam eder.

### 8.5 Cüzdan ve gerçek para

- Bölüm 2'deki satın alınmış, kazanılmış ve promosyon bakiyeleri korunur. Satın alınan ve promosyon EQ doğrudan çekilemez. Promosyon EQ ile ödenen tamamlanmış ders, eğitmen için çekilebilir kazanç doğurur. Promosyonun nakit karşılığı ayrı bütçelenir.
- Öneri — Harcama sırası promosyon, satın alınmış, kazanılmış. Emanette her bakiye türünden gelen tutar saklanır. İadeler kaynaklarına döner. Karma kaynaklı kısmi iadelerin dağıtım kuralı açık.
- Öneri — Her para hareketi atomik, tekrar çağrıda güvenli ve izlenebilir olur. Hash zinciri, işlem türü ve bakiye kaynağı dahil finansal sonucu etkileyen alanları kapsar. Zincirin tamamının değiştirilmesini tespit etmek için bağımsız doğrulama yöntemi belirlenir.
- Açık — Ödeme sağlayıcısının kartla EQ yükleme, farklı satıcılarda harcama, iade ve gecikmeli banka ödemesini desteklemesi. Komisyon tarifesi, çekim limiti, harcama itirazı sonrası zarar paylaşımı ve aynı kimlik adına çekim hesabı kuralı kesinleşecek. Gerçek para açılışı bu doğrulamaya bağlıdır. Kapalı beta test EQ ile başlayabilir.

### 8.6 Önerilen ücretsiz katman mimarisi ve uygulama sırası

| Alan | Başlangıç tercihi |
|---|---|
| Web ve API | Next.js ve TypeScript, Cloudflare Workers Free. Ayrı Go/Rust API daha sonra değerlendirilebilir. |
| Veri, oturum ve gerçek zaman | Supabase PostgreSQL, Auth ve Realtime. Mini sohbet ve oda durumu aynı altyapıyı kullanır. Dış kullanıcılara e-posta ile giriş için SMTP yapılandırılır. |
| Kimlik | Didit Free. Türkiye kimlik kartıyla canlı doğrulama, aynı kimliğin tekrar kullanımı ve güncel kota açılış öncesinde sınanır. |
| Canlı medya | LiveKit Cloud Build. Ders ve çalışma odası dakikaları birlikte izlenir. |
| Dosya ve hazır medya | Cloudflare R2. Yetkili erişimle video, cheatsheet ve kullanım hakkı bulunan lo-fi dosyaları. |
| Yerelleştirme | İlk günden İngilizce ve Türkçe. İlk şartnamedeki çeviri anahtarları ve çevrilebilir veri yapıları korunur. |

- **Faz 1:** Hesap, iki dilli web temeli, veritabanı, işlem defteri ve Didit. Yaşa uygun izinler ve moderasyon için veri modeli.
- **Faz 2:** Test EQ, ders brief'i, rezervasyon, emanet, karşılıklı puanlar, içerik satışı ve ürün puanları. Gerçek para entegrasyonu sağlayıcıya bağlıdır.
- **Faz 3:** LiveKit üzerinden bire bir dersler, ortak tahta ve kod editörü. Yjs ile ortak düzenleme, Pyodide/Web Worker ile Python, izole tarayıcı JavaScript'i ve HTML/CSS önizlemesi. Çalıştırma katmanı Equra oturumundan ayrılır. Ağ erişimi ve çalıştırma süresi sınırlandırılır. Gelen kod kendiliğinden çalışmaz. Tam Node.js/npm ortamı sonraki kapsamdadır.
- **Faz 4:** Pomodoro ve serbest Study Together, görev rozetleri, fiyat ve puana göre keşif. Yerel Android uygulamasının teslim sırası ayrıca belirlenir.

Servis kotaları geliştirme ve açılış aşamalarında yeniden doğrulanır. Bkz. [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/limits/), [Supabase](https://supabase.com/pricing), [Didit](https://didit.me/pricing/), [LiveKit](https://docs.livekit.io/deploy/admin/quotas-and-limits/), [R2](https://developers.cloudflare.com/r2/pricing/).
