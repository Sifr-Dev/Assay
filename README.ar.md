<div dir="rtl" align="right">

<p align="center"><img src="assets/brand/product.svg" alt="Assay" width="64" height="64"></p>

# Assay

[![CI](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml/badge.svg)](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[**English**](README.md) | **العربية**

Assay أداة سطر أوامر لفحص صفحات الويب. تعطى ملف إعدادات بصيغة JSON وقائمة
مسارات، فيفتح كل صفحة داخل Chromium وينفّذ الفحوص المفعّلة، ثم يكتب تقارير
يمكن قراءتها آليًا ويخرج برمز حالة تعتمده خطوط CI. ويستطيع Assay تشغيل خادم
ملفات ثابتة وواجهات API وهمية بنفسه، فتُجرى الفحوص نفسها محليًا دون شبكة.

تغطي الفحوص ما لا تراه اختبارات الوحدة: عنوان المستند بعد التصيير، وبنية
المعالم الدلالية، وأخطاء الطرفية، والفيض الأفقي عند عرض إطار حقيقي، وقواعد
WCAG عبر axe-core، وأهداف الروابط الداخلية، وميزانيتي LCP وCLS المخبريتين،
ولقطة شاشة كاملة، وعقود HTTP بما فيها مخططات استجابة OpenAPI.

الأداة موجّهة إلى من يحتاج بوابة واحدة حتمية لبنية الصفحات وانحدارات إمكانية
الوصول والمسارات المعطوبة، مع مخرجات JUnit تندمج في عارض اختبارات CI القائم.
ليست خدمة مراقبة، ولا تحتفظ بتاريخ؛ كل تشغيل ينتج ملفًا على القرص.

## المتطلبات

- [Bun](https://bun.sh) بالإصدار 1.2 أو أحدث. تعتمد الأداة وخادم الملفات على
  واجهات Bun مباشرة، ويُطوَّر المستودع والاختبارات على Bun 1.4.
- Chromium الخاص بـ Playwright. يشغّل Assay Chromium عبر حزمة `playwright`.
- لا يلزم Node أثناء التشغيل.

## التثبيت من المستودع

لا تتوفر Assay على أي سجل حزم. ثبّتها من المصدر:

```sh
git clone https://github.com/Sifr-Dev/Assay.git
cd Assay
bun install
bunx playwright install chromium
```

لا توجد خطوة بناء. يشغّل Bun مصادر TypeScript مباشرة، ومدخل `bin` يشير إلى
`src/cli.ts`.

## البدء السريع

يضم المستودع موقعًا ثابتًا نظيفًا وصفحة معطوبة. يبدأ الملف الشخصي `fixture`
خادمًا محليًا على منفذ عابر، ويقدّم الصفحات النظيفة عند إطاري عرض للحاسوب
والجوال، ويمرّر مسارَي API وهميين عبر مشغّل العقود.

```sh
bun run assay run --profile fixture
```

```text
$ bun run assay run --profile fixture
$ bun run src/cli.ts run --profile fixture
target fixture
  / [desktop]
  /about.html [desktop]
  /docs.html [desktop]
  / [mobile]
  /about.html [mobile]
  /docs.html [mobile]
target fixture: pass

61 checks: 61 passed, 0 failed, 0 skipped; 7 pages; 6.05s
reports: .assay/fixture/results.json, .assay/fixture/junit.xml, .assay/fixture/report.md
```

ينتهي التشغيل بالرمز `0`، وتُكتب التقارير الثلاثة تحت `.assay/fixture/`.
ويمكن فحص كل سطح على حدة:

```sh
bun run assay a11y --profile fixture
bun run assay links --profile fixture
bun run assay contract --profile fixture
```

يقدّم الملف الشخصي `broken` صفحة واحدة تجمع معلمًا مفقودًا وخطأ في الطرفية
وفيضًا أفقيًا ومخالفتَي axe ورابطًا داخليًا معطوبًا وهدف مقطع مفقودًا. يخرج
بالرمز `1`:

```text
$ bun run assay run --profile broken
$ bun run src/cli.ts run --profile broken
target fixture-broken
  /broken.html [desktop]
target fixture-broken: fail
FAIL fixture-broken /broken.html [desktop] landmarks: missing required landmark: main
FAIL fixture-broken /broken.html [desktop] console: 1 console error
FAIL fixture-broken /broken.html [desktop] overflow: horizontal overflow of 332px (1612px content, 1280px viewport)
FAIL fixture-broken /broken.html [desktop] a11y: 2 accessibility violations across 2 nodes
FAIL fixture-broken /broken.html [desktop] links: 1 broken internal link, 1 missing fragment target

8 checks: 3 passed, 5 failed, 0 skipped; 1 page; 1.06s
reports: .assay/broken/results.json, .assay/broken/junit.xml, .assay/broken/report.md
error: script "assay" exited with code 1
```

ويعيد الأمر `assay report --input <results.json> --out <dir>` توليد التقارير
من نتيجة محفوظة دون تشغيل متصفح.

## الأوامر

```text
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay links     [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay contract  [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| الأمر | ما ينفّذه |
| --- | --- |
| `run` | كل فحوص الصفحة المفعّلة، وأي عقد مضبوط للهدف. |
| `a11y` | فحص axe-core فقط. |
| `links` | زحف عبر HTTP على مراسي الأصل نفسه، والإبلاغ عن الاستجابات غير الناجحة. |
| `contract` | حالات HTTP وOpenAPI المضبوطة فقط. |
| `report` | توليد JUnit وJSON وMarkdown من نتيجة محفوظة. |

تُنفَّذ الأهداف بالتتابع، وكذلك الصفحات. ويفحص زاحف الروابط حتى أربعة عناوين
في وقت واحد افتراضيًا.

## كتالوج الفحوص

لكل فحص معرّف ثابت، ولا يفشل إلا في الحالات المذكورة. وتُسجَّل نتيجة كل فحص
(نجاح أو فشل أو تخطٍّ) في صيغ التقارير الثلاث.

### `title`

يتأكد من أن `document.title` غير فارغ بعد إزالة المسافات الطرفية. وعند ضبط
`expectedTitle` يجب أن يطابق العنوان تمامًا. لا يفحص الفحص وسوم meta ولا طول
العنوان ولا تفرّده بين الصفحات.

### `landmarks`

يتأكد من أن كل اسم في `requiredLandmarks` يطابق عنصرًا واحدًا على الأقل.
القائمة الافتراضية `["main"]`. وتُحوَّل الأسماء المعروفة إلى عناصر وأدوار:

| الاسم | المحدد |
| --- | --- |
| `main` | `main, [role="main"]` |
| `nav` | `nav, [role="navigation"]` |
| `header` | `header, [role="banner"]` |
| `footer` | `footer, [role="contentinfo"]` |
| `aside` | `aside, [role="complementary"]` |
| `form` | `form, [role="form"]` |
| `search` | `[role="search"]` |

وأي قيمة أخرى تُعامل كمحدد CSS خام. يفشل الفحص عندما يكون عدد مطابقات معلم
مطلوب صفرًا. ولا يتحقق من ترتيب المعالم ولا أسمائها المتاحة ولا تداخلها ولا
تفرّد `main`.

### `console`

يتأكد من عدم تسجيل أي رسالة طرفية من النوع `error` ومن عدم طرح استثناء غير
ملتقط بين إنشاء السياق ونهاية مهلة الاستقرار. تُسجَّل التحذيرات في التفاصيل
ولا تُفشل الفحص. ولا تُعد طلبات الشبكة الفاشلة أو الموارد ذات 404 أخطاء
بحد ذاتها؛ تفشل فقط إذا أبلغت عنها الصفحة عبر الطرفية.

### `overflow`

يتأكد من غياب الفيض الأفقي عند إطار العرض الحالي. يقارن الفحص الأكبر من
`documentElement.scrollWidth` و`body.scrollWidth` مع الأكبر من
`documentElement.clientWidth` و`window.innerWidth`. ويفشل عندما يتجاوز الفرق
بكسلًا واحدًا، ويذكر عرض المحتوى وعرض إطار العرض ومقدار الزيادة. لا يسمّي
العنصر المتسبب، ولا يفحص الفيض الرأسي أو الحاويات القابلة للتمرير.

### `a11y`

يحقن axe-core 4.14.1 في الصفحة ويشغّله بالوسوم `wcag2a` و`wcag2aa`
و`wcag21a` و`wcag21aa`. وأي مخالفة تُفشل الفحص. وتسجّل التفاصيل معرّف القاعدة
وأثرها ونص المساعدة ورابطها وعدد العقد وأول عشرة محددات لكل مخالفة، مع عدد
النتائج غير المكتملة والقواعد الناجحة. ولا تُفشل النتائج غير المكتملة الفحص.
والنجاح يعني أن القواعد الآلية المضبوطة لم تجد مخالفة، لا أن الصفحة متاحة.

### `links`

يستخرج كل `a[href]` من DOM بعد التصيير. وتُهمل قيم `href` الفارغة والروابط
التي تقتصر على `#`، إضافة إلى `mailto:` و`tel:` و`javascript:` و`data:` و`sms:`
و`blob:`. وتُوحَّد روابط أصل الهدف وتُطلب بـ `HEAD`، ثم يُعاد الطلب بـ `GET`
عند استجابة `403` أو `405` أو `501`. وتنجح الحالة النهائية من 200 إلى 399.
وتُفحص أهداف المقاطع في الصفحة نفسها عبر `getElementById` وتفشل عند غياب
المعرّف. وتُحصى الروابط الخارجية وتُدرَج في التفاصيل دون جلبها. أما الروابط
التي تُنشأ بعد تفاعل المستخدم فلا يراها الفحص لأنه لا ينقر ولا ينفّذ تفاعلات.

### الأمر `links`

ينفّذ الأمر المستقل `links` زحفًا عرضيًا عبر HTTP من عنوان الهدف الأساسي.
ويحلّل المراسي من استجابات HTML بتعبير نمطي، ويتبع روابط الأصل نفسه حتى
`maxPages` (25 افتراضيًا) و`maxDepth` (2 افتراضيًا)، ويبلّغ عن كل عنوان حالة
غيابه أو حالته 400 فأعلى. ولا ينفّذ JavaScript، فالمسارات التي تُصيَّر في
المتصفح لا يراها. وتُحصى الروابط الخارجية دون جلبها.

### `vitals.lcp` و`vitals.cls`

يسجّل سكربت ابتدائي مراقبين مخزّنين لأكبر رسم للمحتوى (LCP) ولتحولات التخطيط.
وبعد التحميل، وانتظار `networkidle` بسقف زمني، ثم إطارَي رسم و200 مللي ثانية،
يقرأ المشغّل القيمتين مرة واحدة.

- يفشل `vitals.lcp` عندما يتجاوز LCP قيمة `budgets.lcpMs` (2500 مللي ثانية
  افتراضيًا). وإذا لم يُرصد أي إدخال LCP يُتخطى الفحص ولا يُعد ناجحًا.
- يفشل `vitals.cls` عندما يتجاوز مجموع تحولات التخطيط دون إدخال حديث قيمة
  `budgets.cls` (0.1 افتراضيًا).

القياسان مخبريان، من تحميل واحد في Chromium دون خنق الشبكة أو المعالج. وصلاحيتهما
كحدود انحدار لا كبيانات أداء ميدانية.

### `screenshot`

يلتقط صورة PNG كاملة الصفحة إلى
`screenshots/<target>/<viewport>/<path>.png` داخل مجلد التقارير، ويسجّل
المسار النسبي في `results.json`. ولا يفشل الفحص إلا إذا تعذّر الالتقاط أو
الكتابة. لا يقارن Assay الصورة بأي أساس ولا يقرأ البكسلات، فلا يوجد نمط
انحدار بصري.

### `contract.<case>`

ينفّذ طلب HTTP واحدًا لكل حالة. ويجب أن يطابق رمز الحالة `expectStatus`
(القيمة الافتراضية 200). وكل تأكيد يصبح فحصًا مستقلًا:

- `json` يحل مؤشر RFC 6901 ويشترط تساوي القيم بعمق.
- `header` يشترط مطابقة ترويسة بقيمة محددة تمامًا.
- `bodyContains` يشترط وجود سلسلة فرعية في نص الاستجابة.

وعند ضبط `contract.openapi` تُشتق العمليات غير المغطاة بحالة صريحة مع أول
رمز 2xx معلن، ويُتحقق من استجابات JSON وفق المجموعة الفرعية المنفَّذة من
JSON Schema. ويفشل العقد إذا تعذّر قراءة ملف OpenAPI. لا تتشارك الحالات حالة
ولا كوكيز، ولا يوجد تسلسل للطلبات.

### `navigation`

يظهر هذا المعرّف فقط عندما يفشل `page.goto` بعد المحاولات. ويسجّل خطأ التنقل
ويفشل الصفحة. وهو غير قابل للضبط.

## التقارير

يكتب كل أمر فحص ثلاثة ملفات:

- `results.json`: كائن `RunResult` الكامل، بما فيه تفاصيل كل فحص والروابط
  والمؤشرات ومسارات اللقطات.
- `junit.xml`: حالة اختبار لكل فحص، مجمّعة حسب الهدف، بتفاصيل فشل مهروبة. والهدف
  الذي لم ينتج صفحات يحصل على حالة اختبار واحدة على مستوى الهدف.
- `report.md`: ملخص بشري فيه جدول الأهداف والفشل والتخطي والمؤشرات ومراجع
  اللقطات.

ويتحقق `assay report --input <results.json>` من بنية الملف المحفوظ ويعيد توليد
الملفات الثلاثة دون متصفح. وتُطبع مسارات التقارير نسبية إلى مجلد العمل عندما
تقع داخله، ومطلقة فيما عدا ذلك.

## رموز الخروج

| الرمز | المعنى |
| ---: | --- |
| `0` | اكتمل الأمر ولم يفشل أي فحص أو هدف. التخطي لا يُفشل التشغيل. |
| `1` | فشل فحص واحد على الأقل، أو فشل هدف دون أن ينتج فحوصًا. |
| `2` | خطأ في الاستخدام أو الإعدادات أو المدخلات أو المتصفح أو وقت التشغيل. |

العقد الكامل، بما في ذلك أثر تخطي الهدف والاختبارات التي تفرض كل رمز، في
[عقد رموز الخروج](https://github.com/Sifr-Dev/Assay/blob/main/docs/exit-codes.md).

## ما لا يفعله

- لا يوجد انحدار بصري ولا مقارنة بكسلات. تُلتقط اللقطات لينظر إليها الإنسان
  ولا تُقارن أبدًا.
- لا توجد نتيجة Lighthouse ولا تحليل أداء ولا بيانات ميدانية ولا خنق للشبكة
  أو المعالج. إشارتا الأداء الوحيدتان هما LCP وCLS مخبريان لكل تحميل صفحة.
- لا يعمل Firefox أو WebKit. يُشغَّل Chromium فقط.
- لا فحص للروابط الخارجية ولا اكتشاف للروابط التي يصنعها JavaScript ولا رحلات
  متعددة الخطوات. تُحمَّل كل صفحة مرة واحدة لكل إطار عرض.
- لا تدفقات API مصادقة ولا تجهيزات مشتركة بين حالات العقد ولا تسلسل للطلبات.
- لا لوحة معلومات مستضافة ولا تاريخ تشغيلات ولا رسوم اتجاهات ولا إشعارات.
  التقارير ملفات.
- لا YAML ولا استبدال لمتغيرات البيئة ولا توسيع للأسرار في الإعدادات. JSON فقط.
- لا تنفيذ متوازٍ للأهداف أو الصفحات. فحوص روابط HTTP وحدها تستخدم تجمّع تزامن
  محدودًا.

## التوثيق

- [الإعدادات](https://github.com/Sifr-Dev/Assay/blob/main/docs/configuration.md): كل حقل وقيمته الافتراضية وقاعدة أسبقيته.
- [البنية](https://github.com/Sifr-Dev/Assay/blob/main/docs/architecture.md): دورة حياة العملية والمشغّل والفحوص ونموذج التقارير.
- [التحقق](https://github.com/Sifr-Dev/Assay/blob/main/docs/verification.md): حزمة الاختبارات ومصفوفة العينات وأوامر CI.
- [الحدود](https://github.com/Sifr-Dev/Assay/blob/main/docs/limits.md): مصفوفة المتصفحات والتفاوت ومدى تغطية axe-core وحدود أخرى.
- [رموز الخروج](https://github.com/Sifr-Dev/Assay/blob/main/docs/exit-codes.md): عقد رموز الخروج كاملًا.
- [الوثائق العربية](https://github.com/Sifr-Dev/Assay/blob/main/docs/ar/): المستندات العميقة نفسها بالعربية.

## بنية المستودع

```text
assets/brand/       علامة المنتج ولافتة Sifr التي يستخدمها ملفا README
docs/               الإعدادات والبنية والتحقق والحدود ورموز الخروج
fixtures/site/      موقع ثابت حتمي، فيه صفحة معطوبة
fixtures/openapi.json
src/
  cli.ts            تحليل الوسائط والمخرجات ورموز الخروج
  config.ts         مخطط Zod وحل الملفات الشخصية
  runner.ts         قيادة Playwright وإعادة المحاولة واللقطات
  report.ts         توليد JUnit وMarkdown وJSON
  retry.ts          تراجع أسي محدود السقف
  server.ts         خادم Bun لملفات ثابتة مع مسارات وهمية
  types.ts          نموذج النتائج والملخصات
  checks/
    page.ts         العنوان والمعالم والطرفية والفيض والمؤشرات
    a11y.ts         حقن axe-core ووسوم WCAG
    links.ts        استخراج الروابط وفحصها والزاحف
    contract.ts     حالات HTTP ومؤشرات JSON ومجموعة OpenAPI الفرعية
tests/              اختبارات الوحدة والاختبارات الشاملة
assay.config.json   إعداد عامل بملفات fixture وbroken وlive
```

<p align="center"><picture><source media="(prefers-color-scheme: light)" srcset="assets/brand/lockup-horizontal-light.svg"><img src="assets/brand/lockup-horizontal-dark.svg" alt="Sifr" width="240"></picture><br><sub><a href="https://sifr.is-a.dev/p/assay/">Assay</a> · part of <a href="https://sifr.is-a.dev">Sifr</a> · <a href="assets/brand/README.md">Brand assets</a></sub></p>

## الترخيص

MIT (c) 2026 Mohamed Salahy. راجع [LICENSE](LICENSE).

</div>
