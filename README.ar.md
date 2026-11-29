<div dir="rtl" align="right">

# Assay

[**English**](README.md) | **العربية**

<p align="center">
  <img src="assets/negative-mark.svg" width="64" height="64" alt="شعار Negative">
</p>

[![CI](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml/badge.svg)](https://github.com/Sifr-Dev/Assay/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Assay مجموعة أدوات مبنية بـ Bun وTypeScript تشغّل Playwright مقابل خادم
ملفات ثابتة تجريبي محلي أو موقع حقيقي، وتنفّذ فحوصات المتصفح وإمكانية الوصول
والروابط وعقود واجهات API، ثم تكتب تقارير بصيغ JUnit XML وJSON وMarkdown.

الأداة مصمّمة لفحوصات قابلة للتكرار لا للوحات المعلومات: كل تشغيل له رمز خروج
حتمي، وكل فحص له معرّف ثابت، ويمكن استهلاك المخرجات من CI أو من الطرفية أو من
سكربت.

## ما الذي يفحصه

| الفحص | المعرّف | يفشل عندما |
| --- | --- | --- |
| عنوان المستند | `title` | يكون العنوان فارغًا، أو يختلف عن `expectedTitle` عند ضبطه. |
| المعالم الدلالية | `landmarks` | يكون معلم مطلوب (`main` افتراضيًا) مفقودًا. |
| أخطاء الطرفية | `console` | تسجّل الصفحة خطأ في الطرفية أو تطرح استثناءً غير مُلتقط. |
| التجاوز الأفقي | `overflow` | يتجاوز `scrollWidth` عرض إطار العرض بأكثر من 1 بكسل. |
| إمكانية الوصول | `a11y` | يبلّغ axe-core عن مخالفة WCAG 2.0/2.1 من المستوى A/AA. |
| الروابط الداخلية | `links` | يكون رابط داخلي غير قابل للوصول أو هدف مقطع في الصفحة نفسها مفقودًا. |
| مؤشرات الويب الحيوية | `vitals.lcp`، `vitals.cls` | يتجاوز LCP أو CLS الميزانية المضبوطة. |
| لقطة الشاشة | `screenshot` | يتعذّر كتابة لقطة الشاشة كاملة الصفحة. |
| عقد API | `contract.*` | لا يطابق رمز حالة HTTP أو ترويسة أو مؤشر JSON أو سلسلة داخل الجسم أو مخطط استجابة OpenAPI. |

تُفعَّل الفحوصات لكل هدف، مع الرجوع إلى الملف الشخصي (profile) ثم القيم
الافتراضية.

## المتطلبات

- [Bun](https://bun.sh) الإصدار 1.2 أو أحدث (طُوّر باستخدام 1.4.4)
- Chromium الخاص بـ Playwright: `bunx playwright install chromium`

لا توجد خطوة بناء. يشغّل Bun مصادر TypeScript مباشرة.

## البدء السريع

```sh
bun install
bunx playwright install chromium
bun run assay run --profile fixture
```

يبدأ الملف الشخصي `fixture` المضمّن خادمًا محليًا للملفات الثابتة على منفذ
عابر، ويقدّم `fixtures/site`، وينفّذ كل فحص مفعّل على ثلاث صفحات عند إطاري
عرض للحاسوب والجوال. كما يختبر واجهة API الوهمية المضمّنة عبر مشغّل العقود.

## واجهة سطر الأوامر

```text
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>]
assay links     [--config <path>] [--profile <name>] [--out <dir>]
assay contract  [--config <path>] [--profile <name>] [--out <dir>]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| الخيار | المعنى |
| --- | --- |
| `--config <path>` | ملف الإعدادات. القيمة الافتراضية `assay.config.json`. |
| `--profile <name>` | الملف الشخصي المراد تنفيذه. مطلوب عندما يعرّف الإعداد أكثر من ملف شخصي. |
| `--out <dir>` | مجلد التقارير. يتجاوز `reportDir` الخاص بالملف الشخصي. |
| `--input <path>` | ملف JSON للنتائج من أجل `assay report`. القيمة الافتراضية `.assay/results.json`. |
| `--verbose` | طباعة الفحوصات الناجحة إلى جانب الفاشلة. |

رموز الخروج:

| الرمز | المعنى |
| ---: | --- |
| `0` | اكتمل التشغيل ولم يفشل أي فحص. التخطي لا يفشل التشغيل. |
| `1` | فشل فحص واحد على الأقل أو هدف واحد على الأقل. |
| `2` | خطأ في الاستخدام أو الإعدادات أو وقت التشغيل. |

أمثلة:

```sh
bun run assay a11y --profile fixture
bun run assay links --profile fixture
bun run assay contract --profile fixture
bun run assay run --profile live --out .assay/live
bun run assay report --input .assay/fixture/results.json --out /tmp/assay-report
```

يشغّل `a11y` أداة axe فقط، ويجري `links` زحفًا عبر HTTP على الروابط الداخلية
من الأصل نفسه، ويشغّل `contract` حالات العقود فقط. أما `run` فينفّذ فحوصات
المتصفح المفعّلة للهدف، وحالات العقد أيضًا عندما يملك الهدف كتلة `contract`.

## الإعدادات

يقرأ Assay ملف JSON يتحقق منه باستخدام Zod. تُرفض الحقول غير المعروفة حتى لا
يؤدي خطأ مطبعي إلى تعطيل فحص بصمت. ملف
[`assay.config.json`](assay.config.json) المضمّن مثال كامل وعامل.

### المستوى الأعلى

```json
{
  "version": 1,
  "defaults": {},
  "targets": [],
  "profiles": {}
}
```

يجب أن تكون قيمة `version` مساوية لـ `1`. ويحتاج `targets` إلى مدخل واحد على
الأقل. ويربط `profiles` اسم الملف الشخصي بتحديد وتجاوزات.

### القيم الافتراضية

| الحقل | القيمة الافتراضية | ملاحظات |
| --- | --- | --- |
| `timeoutMs` | `30000` | لكل عملية تنقل ولكل طلب HTTP. |
| `retries` | `1` | محاولات إضافية بعد الأولى، من 0 إلى 10. |
| `retryDelayMs` | `500` | التأخير الأساسي للتراجع الأسي المحدود. |
| `viewports` | حاسوب 1280×800، جوال 390×844 | تُطبَّق عندما لا يضبطها الملف الشخصي أو الهدف. |
| `checks` | جميعها مفعّلة | راجع جدول الفحوصات أعلاه. |
| `budgets` | `{ "lcpMs": 2500, "cls": 0.1 }` | يمكن حذف أي مفتاح لتخطي تلك الميزانية. |
| `links` | `{ "maxPages": 25, "maxDepth": 2, "concurrency": 4 }` | يُستخدم في زحف `links`. |
| `requiredLandmarks` | `["main"]` | أسماء أو محدّدات CSS خام. |
| `reportDir` | `.assay` | نسبةً إلى ملف الإعدادات. |

### الأهداف

```json
{
  "name": "fixture",
  "baseUrl": "http://127.0.0.1:4173",
  "paths": ["/", "/about.html"],
  "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
  "checks": { "screenshot": false },
  "budgets": { "lcpMs": 2500, "cls": 0.1 },
  "retries": 1,
  "timeoutMs": 30000,
  "optional": false,
  "expectedTitle": "Optional exact title",
  "requiredLandmarks": ["main", "nav"],
  "serve": { "root": "./fixtures/site", "port": 0, "routes": [] },
  "contract": { "openapi": "./fixtures/openapi.json", "cases": [] }
}
```

- يجب أن يكون `baseUrl` عنوان URL مطلقًا، ويجب أن تبدأ `paths` بالشرطة المائلة `/`.
- تعني `optional: true` أن الهدف غير القابل للوصول يُبلَّغ عنه كمتخطّى بدلًا من
  فاشل. وهكذا يبقى هدف الموقع الحقيقي خارج مسار CI الإلزامي.
- يبدأ `serve.port: 0` الخادم الثابت على منفذ عابر ويعيد كتابة عنوان الهدف إلى
  المنفذ الفعلي. أما مع منفذ غير صفري فيجب أن يطابق المنفذ قيمة `baseUrl`.
- يضيف `serve.routes` نقاط نهاية وهمية مضمّنة قبل البحث في نظام الملفات. لكل
  مسار الحقول `path` و`method` و`status` و`body` أو `json`، وترويسات اختيارية
  `headers`.
- `contract.openapi` مسار ملف يُحلّ نسبةً إلى ملف الإعدادات.

### الملفات الشخصية

```json
{
  "fixture": {
    "targets": ["fixture"],
    "reportDir": ".assay/fixture",
    "retries": 1,
    "timeoutMs": 30000,
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "checks": { "a11y": true },
    "budgets": { "lcpMs": 2500 },
    "requiredLandmarks": ["main"]
  }
}
```

ترتيب حل القيم في `viewports` و`retries` و`timeoutMs` و`budgets`
و`requiredLandmarks` هو **الهدف ← الملف الشخصي ← القيم الافتراضية**. وتُدمَج
`checks` دمجًا سطحيًا بالترتيب نفسه، فيمكن للهدف تعطيل فحص واحد دون إعادة ذكر
البقية.

يوفّر المستودع ثلاثة ملفات شخصية:

| الملف الشخصي | الهدف | الغرض |
| --- | --- | --- |
| `fixture` | `fixture` | التشغيل المحلي الإلزامي: ثلاث صفحات وإطارا عرض وعقد API وهمي. |
| `broken` | `fixture-broken` | عرض فشل مقصود: معلم مفقود وخطأ في الطرفية وتجاوز أفقي ومخالفات axe وروابط معطوبة. يخرج بالرمز `1`. |
| `live` | `live-site` | تشغيل شبكي حقيقي اختياري على `https://sifr.is-a.dev`. |

### حالات العقد

```json
{
  "name": "health",
  "method": "GET",
  "path": "/api/health",
  "expectStatus": 200,
  "jsonBody": null,
  "headers": {},
  "assertions": [
    { "type": "json", "pointer": "/status", "equals": "ok" },
    { "type": "header", "name": "content-type", "equals": "application/json; charset=utf-8" },
    { "type": "bodyContains", "value": "1.0.0" }
  ]
}
```

تدعم التأكيدات مطابقة مؤشر JSON وفق RFC 6901، ومطابقة ترويسة تامة، وسلسلة فرعية
داخل الجسم. وعند ضبط مستند OpenAPI تُشتق العمليات غير المغطاة بحالة صريحة
تلقائيًا، ويُتحقق من استجابات JSON مقابل المخطط الموثّق (مجموعة فرعية عملية:
`$ref` و`type` و`required` و`properties` و`items` و`enum` و`const` و`nullable`
و`allOf` و`oneOf` و`anyOf` و`minimum` و`maximum` و`minItems` و`minLength`
و`pattern`). ولا تُحلّ سوى المراجع `#/...` داخل المستند نفسه.

## مخرجات حقيقية

### تشغيل fixture

`bun run assay run --profile fixture` مقابل الموقع الثابت وواجهة API الوهمية
المضمّنين:

```text
target fixture
  / [desktop]
  /about.html [desktop]
  /docs.html [desktop]
  / [mobile]
  /about.html [mobile]
  /docs.html [mobile]
target fixture: pass

61 checks: 61 passed, 0 failed, 0 skipped; 7 pages; 5.86s
reports: .assay/fixture/results.json, .assay/fixture/junit.xml, .assay/fixture/report.md
```

الصفحات السبع هي ست تركيبات صفحة/إطار عرض في المتصفح بالإضافة إلى صفحة عقد
واحدة. أما تشغيل العقود وحده فأصغر:

```console
$ bun run assay contract --profile fixture --verbose
target fixture
target fixture: pass
PASS fixture (contract) [http] contract.health: GET /api/health -> 200 in 1ms
PASS fixture (contract) [http] contract.health.schema: response matches OpenAPI schema
PASS fixture (contract) [http] contract.health.assertion1: JSON pointer /status matches
PASS fixture (contract) [http] contract.health.assertion2: body contains "1.0.0"
PASS fixture (contract) [http] contract.openapi GET /api/items: GET /api/items -> 200 in 0ms
PASS fixture (contract) [http] contract.openapi GET /api/items.schema: response matches OpenAPI schema
PASS fixture (contract) [http] contract.openapi: OpenAPI document loaded; 1 operation derived

7 checks: 7 passed, 0 failed, 0 skipped; 1 pages; 0.01s
```

```console
$ bun run assay links --profile fixture --verbose
target fixture
target fixture: pass
PASS fixture (crawl) [http] links: crawled 3 pages; no broken internal links

1 checks: 1 passed, 0 failed, 0 skipped; 1 pages; 0.01s
```

### حالات فشل مقصودة

يقدّم الملف الشخصي `broken` الصفحة `fixtures/site/broken.html`، التي تحتوي على
عيب واحد من كل نوع. يخرج الأمر بالرمز `1`:

```console
$ bun run assay run --profile broken
target fixture-broken
  /broken.html [desktop]
target fixture-broken: fail
FAIL fixture-broken /broken.html [desktop] landmarks: missing required landmark: main
FAIL fixture-broken /broken.html [desktop] console: 1 console error
FAIL fixture-broken /broken.html [desktop] overflow: horizontal overflow of 332px (1612px content, 1280px viewport)
FAIL fixture-broken /broken.html [desktop] a11y: 2 accessibility violations across 2 nodes
FAIL fixture-broken /broken.html [desktop] links: 1 broken internal link, 1 missing fragment target

8 checks: 3 passed, 5 failed, 0 skipped; 1 pages; 0.99s
```

### تشغيل حقيقي اختياري

`bun run assay:live` (أو ما يعادله `bun run assay run --profile live`) مقابل
`https://sifr.is-a.dev` بتاريخ 2026-11-29. الهدف موسوم بـ `optional: true`،
وهذا التشغيل ليس جزءًا من CI الإلزامي:

```text
target live-site
  / [desktop]
target live-site: fail
FAIL live-site / [desktop] a11y: 2 accessibility violations across 10 nodes
FAIL live-site / [desktop] vitals.lcp: LCP 11608ms exceeds budget 8000ms

8 checks: 6 passed, 2 failed, 0 skipped; 1 pages; 19.72s
```

فشلان في إمكانية الوصول هما `aria-prohibited-attr` (ست عقد، معظمها عناصر
`span` تحمل `aria-label` تحت معرّفات عناوين) و`color-contrast`. كشف التشغيل
الحقيقي مشكلة فعلية، وهذا هو الغرض من الملف الشخصي الاختياري.

## التقارير

يكتب كل أمر فحص ثلاثة ملفات في مجلد التقارير:

- `results.json` — كائن `RunResult` الكامل، بما في ذلك تفاصيل كل فحص والروابط
  والمؤشرات الحيوية ومسارات لقطات الشاشة. مفيد للوحات المعلومات المخصصة.
- `junit.xml` — حالة اختبار واحدة لكل فحص، مع أجنحة على مستوى الهدف وتفاصيل
  الفشل بعد تهريبها لمحارف XML. مناسب لمبلّغات اختبارات CI.
- `report.md` — ملخص بشري يتضمن جدول الأهداف والفشل والتخطي والمؤشرات الحيوية
  ومراجع لقطات الشاشة.

مقتطف Markdown من تشغيل fixture:

```md
# Assay report: fixture

**61 checks: 61 passed, 0 failed, 0 skipped across 7 page checks and 1 targets.**

| Target | Status | Pages | Failed checks | Skipped checks | Duration |
| --- | --- | ---: | ---: | ---: | ---: |
| fixture | pass | 7 | 0 | 0 | 5.86s |
```

مقتطف JUnit:

```xml
<testsuites name="assay" tests="61" failures="0" errors="0" skipped="0" time="5.913" timestamp="2026-11-28T23:56:27.620Z">
  <testsuite name="fixture" tests="61" failures="0" errors="0" skipped="0" time="5.860">
    <testcase name="(contract) [http] contract.health" classname="fixture" time="0.007"/>
    <testcase name="/ [desktop] title" classname="fixture" time="1.008"/>
    <testcase name="/ [desktop] a11y" classname="fixture" time="1.008"/>
```

يعيد `assay report --input <results.json>` توليد JUnit وMarkdown من نتيجة JSON
محفوظة دون تشغيل متصفح.

تُكتب لقطات الشاشة كملفات PNG كاملة الصفحة تحت
`screenshots/<target>/<viewport>/<path>.png`. يسجّل Assay مسارات الملفات لكنه
لا يقارن البكسلات أو يفحصها؛ ولا توجد قاعدة أساسية للمقارنة البصرية.

## الاختبارات وCI

```sh
bun run typecheck   # tsc --noEmit
bun test            # 58 tests across 8 files
```

تغطي الحزمة القيم الافتراضية للإعدادات والتحقق منها وأسبقية الحل، والتراجع في
إعادة المحاولة والأخطاء غير القابلة لإعادة المحاولة، وتوليد التقارير وأعدادها
ورحلة الذهاب والإياب، والخادم الثابت (التوجيه وأنواع MIME ومنع اختراق المسار
ونقاط النهاية الوهمية)، وتطبيع الروابط والزحف، والتحقق من مخطط العقود، وتحليل
سطر الأوامر، وتشغيل Playwright من طرف إلى طرف على fixture يؤكد نجاحًا نظيفًا
وكل نمط فشل.

يثبّت CI (`.github/workflows/ci.yml`) الإصدار Bun 1.4.4 وChromium، ويشغّل فحص
الأنواع وحزمة الاختبارات، ثم ينفّذ الملف الشخصي `fixture` وأمرَي `contract`
و`links` ويرفع `.assay` كأثر. لا يلزم وصول إلى الشبكة.

الملف `.github/workflows/live.yml` يدوي (`workflow_dispatch`) واختياري: يشغّل
الملف الشخصي الحقيقي ويرفع تقريره ولا يتحكم في `main`. يمكن لموقع حقيقي أن
يفشل في ميزانية إمكانية الوصول أو LCP دون أن يكسر CI مجموعة الأدوات.

## بنية المستودع

```text
assets/             Negative mark referenced by both READMEs
src/
  cli.ts            argument parsing, progress output, exit codes
  config.ts         Zod schema, profile resolution, precedence
  runner.ts         Playwright orchestration, retries, screenshots, reports
  report.ts         JUnit XML, Markdown and JSON rendering
  retry.ts          capped exponential backoff
  server.ts         Bun static server with inline mock routes
  types.ts          result model and summaries
  checks/
    page.ts         title, landmarks, console, overflow, vitals
    a11y.ts         axe-core injection and WCAG tags
    links.ts        link extraction, checking, BFS crawler
    contract.ts     HTTP cases, JSON pointers, OpenAPI subset
fixtures/site/      deterministic static site, including a broken page
fixtures/openapi.json
tests/              unit and end-to-end tests
assay.config.json   working config with fixture, broken and live profiles
```

## القيود

- قياس LCP وCLS **مخبري** من تحميل واحد في Chromium دون خنق الشبكة أو
  المعالج. هما مفيدان كميزانيات لا كبيانات ميدانية، وقد يتفاوت LCP الحقيقي
  تفاوتًا كبيرًا بين تشغيل وآخر.
- تؤتمت axe-core مجموعة فرعية فقط من WCAG. النجاح لا يعني أن الصفحة متاحة، بل
  يعني أن قواعد axe المضبوطة لم تجد مخالفات.
- يُشغَّل Chromium فقط. لا توجد مصفوفة WebKit أو Firefox.
- تُفحص الروابط الداخلية عبر HTTP. يحلّل الزاحف المراسي بتعبير نمطي ولا ينفّذ
  الروابط المكتشفة عبر JavaScript. تُعدّ الروابط الخارجية وتُدرَج لكن لا تُجلب.
- تُلتقط لقطات الشاشة ولا تُقارن أبدًا. لا يوجد نمط انحدار بصري.
- ينفّذ مدقق OpenAPI مجموعة فرعية عملية من JSON Schema لا المواصفة الكاملة،
  ويتعامل مع أجسام استجابات JSON فقط.
- حالات العقد طلبات مفردة بلا حالة. لا توجد تدفقات مصادقة أو تجهيزات أو تسلسل
  للطلبات.
- تعمل الأهداف بالتتابع، والصفحات داخل الهدف نفسه تعمل بالتتابع أيضًا.
- الإعدادات بصيغة JSON فقط. لا يوجد استبدال لمتغيرات البيئة ولا YAML.
- تنطبق إعادة المحاولة على أعطال التنقل/الجلب العابرة. أما الفشل الحتمي فلا يُعاد الفحص.

## الترخيص

MIT © 2026 Mohamed Salahi. راجع [LICENSE](LICENSE).

</div>
