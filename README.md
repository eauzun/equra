# Equra · Kapalı beta

Güncel ürün kuralları için bu depodaki `equra_master_specification.md` belgesini kullanın.

## Yerel çalışma

Node.js 22 veya üzeri ile `npm install`, ardından `npm run dev`. Uygulama `http://localhost:3000` üzerinden açılır. Supabase değerleri boşsa Türkçe ve İngilizce önizleme kullanılabilir.

Hesap ve cüzdan akışı için:

1. Supabase projesinde `supabase/migrations` altındaki SQL dosyalarını numara sırasıyla uygulayın.
2. `.env.example` dosyasını `.env.local` olarak kopyalayıp proje URL'sini ve yayımlanabilir anahtarı girin. Servis anahtarı istemcide kullanılmaz.
3. Supabase Auth ayarlarında uygulamanın URL'sini ve izinli dönüş adreslerini tanımlayın. Ekip dışı kullanıcılar için SMTP yapılandırın.
4. E-postayla gelen bağlantıyla giriş yapın. Yetkili SQL oturumundan test kredisi eklenince “Cüzdanı yenile” ile işlemi görüntüleyin.

Örnek yönetici işlemi. Aynı işlem UUID'siyle aynı girdiler tekrar verilirse yeni kredi oluşmaz. Tutar yüzde birlik EQ birimiyle yazılır. 2.000 birim 20 EQ eder.

```sql
select equra_private.append_test_credit(
  '<auth kullanıcısının UUID değeri>'::uuid,
  gen_random_uuid(),
  'promo',
  2000
);
```

## Kapsam

- Türkçe ve İngilizce web arayüzü, dil tercihi, Supabase e-posta bağlantısıyla giriş ve kullanıcıya özel test cüzdanı.
- Ekleme dışında yazmaya kapalı test defteri, bakiye ayrımı, tekrar çağrı güvenliği ve kazanılmış test kredilerinde 168 saatlik çekim uygunluğu hesabı.
- Test defterinde PostgreSQL'in yerleşik SHA-256 işlevi kullanılıyor. Üretimde öngörülen BLAKE3, bağımsız zincir doğrulaması, üretim ödeme işlemleri ileride uygulanacak. Cüzdan etiketi yalnızca test uygunluğunu gösterir.
- Didit canlı bağlantısı, çocuk hesaplarının işlem izinleri ve gerçek ödemeler ayrı geliştirme adımlarıdır.

`npm run build` üretim derlemesini, `npm test` SQL senaryolarını çalıştırır.

## Test EQ ile canlı ders rezervasyonu

İki test hesabıyla giriş yapın. Eğitmen test ilanı yayımlar. Öğrenci dersi talep eder, brief sohbeti üzerinden kapsamı görüşür ve iki taraf güncel metni ve saati onaylar. Test EQ iki onaydan sonra emanete geçer. Kapalı betada rezervasyon öncesi iki taraf da iptal edebilir. Emanet sonrasında eğitmen tam iade yapabilir.

Ders süresi tamamlanınca öğrenci ödemeyi serbest bırakır. Net test tutarı eğitmen cüzdanına eklenir. Beta testinde komisyon oranı sıfırdır. Ödeme sonrası iki taraf birer kez puan verebilir. Karşı tarafın puanı iki puan da girildiğinde veya yedi gün dolduğunda görünür. Beta puan süresi uygulama varsayımıdır. Liste ve sohbet değişiklikleri yenileme düğmesiyle gelir.

Bu akış test EQ kullanır ve gerçek para tahsil etmez. Sağlayıcı seçimi, kart yüklemesi, banka ödemesi, Didit, öğrenci/eğitmen profil puanı, ders görüşmesi ve itiraz süreci henüz bağlanmadı.

## Çalışma odaları

Ana sayfadaki çalışma odaları hesabı olmayan ziyaretçilere de açıktır. 15/45 ve 30/90 Pomodoro odalarının sayaçları ortak UTC başlangıcına göre ilerler. Tarayıcı düzenli olarak `/api/study-clock` uç noktasından saat farkını hesaplar. Serbest çalışma odası sayaç kullanmaz.

İki özgün lo-fi döngüsü yerel dosya olarak sunulur. Kullanıcı bir parça veya saate göre sırayla çalan oda yayınını seçebilir. Dosyalar `python scripts/generate-lofi.py` ile yeniden üretilebilir. Oda seçimi bu aşamada kullanıcı arayüzünde tutulur. Katılımcı listesi, yazılı sohbet, mola sesi ve isteğe bağlı kamera için ortak oda bağlantısı henüz yoktur.

## Görüntülü canlı ders

Sunucu ayarlarına `LIVEKIT_URL`, `LIVEKIT_API_KEY` ve `LIVEKIT_API_SECRET` eklenir. LiveKit anahtarı ve gizli anahtar tarayıcı değişkeni olarak tanımlanmaz. Uygulama hesabında sunucunun yönettiği `app_metadata.equra_lesson_media` izni, yaş ve iletişim izinleri akışı tamamlanana kadar kontrollü test hesaplarına atanabilir.

Emaneti alınmış dersin katılımcıları başlangıçtan en fazla beş dakika önce kendi ders odasına girebilir. Mikrofon, kamera ve ekran paylaşımı kullanıcı tarafından açılır. Kamera 720p yakalama hedefiyle başlar. Adaptive Stream, Dynacast, simulcast ve konuşma için mono DTX etkin. Çalışma odaları bu bağlantıyı kullanmaz. Tarayıcı ders sonunda bağlantıyı kapatır. Açılmış bir bağlantının süre sonunda veya erişim geri alındığında sunucudan zorla kesilmesi ayrıca uygulanmalıdır.

## İçerik pazarı

Video eğitim ve cheatsheet ilanları Supabase Storage'daki özel `equra-content` alanını kullanır. Ürün sayfasındaki dosya bağlantısı yalnızca satıcı ve satın alan hesap için üretilir. Satın alma, bakiye tahsisi ve satıcı kazancı aynı işlem içinde tamamlanır. Satın alan her ürün için bir puan verebilir. Katalogda tür, fiyat ve ürün puanı filtreleri vardır.

İçerik alma ve satma izinleri sunucunun yönettiği hesap izinleriyle verilir. KYC ve yaşa bağlı izin akışları tamamlanana kadar yalnızca kontrollü hesaplarda açılır. Bu sürümde dosya limiti 25 MB, ödeme test EQ ile yapılır.
