# Portfolio case study

## A personal universe for your mind

VOIDSPACE lets people put thoughts somewhere private, see connections between them, and return to concentrated work. V3 gives each activity its own space inside a single dark observatory. Capture sits beside the Living Core, the archive becomes a Galaxy, and a quiet horizon anchors the Focus timer. Insights turns saved activity into a personal record.

The design combines a dark navy ground, restrained lavender controls, fine orbital paths and readable type. A shader-animated Three.js sculpture gives Home a sense of depth. An SVG rendition covers reduced motion or unavailable WebGL and keeps capture independent of graphics. Galaxy uses Canvas 2D for spatial browsing and provides a paginated list for direct access to every thought.

The implementation uses Next.js, React, TypeScript, Tailwind CSS, Motion, Three.js, React Three Fiber, Canvas 2D, Web Audio, Dexie and IndexedDB. Vitest and Playwright cover logic, persistence and browser interactions. The project stores data on the device and reads V2 backups.

## Before and after

V2 established the privacy and data model with separate writing and archive views. V3 places writing on Home, expands the archive into an explicitly linked Galaxy, preserves the recoverable timer while adding breaks and audio, and gives personal activity a dedicated Insights view.

With 5,000 synthetic thoughts on the tested laptop, V3's default Galaxy reached its ready state in a median of 1.512 seconds with 152 DOM elements. V2 took 2.729 seconds with 641 elements and a 160-star preview cap. The maps do different work, and the smaller archives reached the ready state slightly faster on V2.

Use a 1920×1080 Home screenshot as the cover. Pair it with Galaxy details, Focus, Insights and mobile screens. Capture images from a production build in a fresh browser context seeded with synthetic records. See [V2 to V3](V2_TO_V3.md) and the [performance report](PERFORMANCE_REPORT.md) for the technical comparison.

V3.1 refines the visual execution of V3 without changing its architecture or data. The Living Core has continuous luminous strands, the Galaxy has a richer atmosphere, and Focus has a procedural planetary horizon. See [V3.1 refinement](V3_1_REFINEMENT.md) and the [V3.1 final audit](V3_1_FINAL_AUDIT.md).

## Türkçe proje anlatımı

VOIDSPACE, düşünceleri cihazda saklamak, aralarındaki ilişkileri görmek ve odaklanmaya dönmek için tasarlanmış kişisel bir çalışma alanı. V3’te yazma alanı etkileşimli Living Core ile aynı ekranda yer alıyor. Galaxy, kategorileri ve kullanıcının kurduğu bağlantıları gösteriyor. Focus, oturumları ve molaları yönetirken Insights biriken etkinliği görünür kılıyor.

Ana ekrandaki Three.js heykeli çalışırken yazma alanı kullanılabiliyor. WebGL kullanılamadığında SVG görünümü devreye giriyor. Galaxy’nin Canvas 2D haritasına klavyeyle erişilebilen sayfalı bir liste eşlik ediyor. Düşünceler, oturumlar ve ayarlar IndexedDB’de tutuluyor. V2 yedekleri içe aktarılabiliyor. Gerçek uygulama ekranları, yalnızca bu çekimler için oluşturulmuş örnek verilerle portföyde gösteriliyor.

### Teknik tasarım ve V2’den geçiş

V2, yazma ile arşivi ayrı görünüm olarak sunuyordu. V3 yazmayı ana ekrana aldı, arşive kullanıcının oluşturduğu bağlantıları ve favorileri ekledi, odaklanma geçmişini ayrı bir Insights görünümüne taşıdı. Zamanlayıcı, sayfa yeniden açıldığında oturumu zaman damgalarından kurtarmaya devam ediyor. Ortam sesleri Web Audio ile cihazda üretiliyor ve kullanıcı etkileşimiyle başlıyor.

5.000 sentetik düşünceyle yapılan ölçümde V3 Galaxy, 152 DOM öğesiyle medyan 1,512 saniyede hazır oldu. V2’nin 160 yıldızla sınırlı önizlemesi 641 öğe kullandı ve 2,729 saniyede hazır oldu. Harita kapsamları farklıydı ve küçük arşivler V2’de biraz daha hızlı açıldı.

Arayüz Next.js, React, TypeScript, Tailwind CSS ve Motion ile geliştirildi. Living Core, Three.js ve React Three Fiber kullanıyor. Dexie, IndexedDB işlemlerini yönetiyor. Vitest, veri ve uygulama mantığını, Playwright ise gerçek tarayıcıdaki akışları doğruluyor. Portföy kapağı için 1920×1080 ana ekranı, ürün ayrıntıları için Galaxy düşünce paneli ve mobil ekranları kullanın.
