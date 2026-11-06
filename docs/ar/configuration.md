<div dir="rtl" align="right">

[English](../configuration.md) | **العربية**

# الإعدادات

تقرأ Assay ملف JSON واحدًا. المسار الافتراضي `assay.config.json` في دليل العمل،
و`--config <path>` يختار ملفًا آخر. والمخطط مُصدَّر بـ`"version": 1` ويُتحقق منه
بـZod. وتُرفض المفاتيح المجهولة في كل مستوى. وتذكر رسالة الخطأ المسار المخالف،
مثل `targets.0.retires: Unrecognized key`.

وملف [`assay.config.json`](../../assay.config.json) المضمّن في المستودع مثال عامل
كامل تستخدمه جولات المستودع نفسها.

## المستوى الأعلى

```json
{
  "version": 1,
  "defaults": {},
  "targets": [],
  "profiles": {}
}
```

| الحقل | مطلوب | المعنى |
| --- | --- | --- |
| `version` | نعم | يجب أن يكون العدد `1`. |
| `targets` | نعم | هدف واحد على الأقل. |
| `defaults` | لا | قيم تُستخدم عندما لا يضبطها ملف شخصي وهدف. |
| `profiles` | لا | اختيارات مسمّاة لأهداف مع تجاوزات. |
| `$schema` | لا | مقبول لأدوات المحرر ويتجاهله المشغّل. |

## القيم الافتراضية

| الحقل | الافتراضي | المدى المقبول |
| --- | --- | --- |
| `timeoutMs` | `30000` | 1000 إلى 300000. لكل تنقل ولكل طلب HTTP. |
| `retries` | `1` | 0 إلى 10. محاولات إضافية بعد الأولى. |
| `retryDelayMs` | `500` | 0 إلى 30000. التأخير الأساسي للتراجع الأسي. |
| `viewports` | desktop `1280x800`، mobile `390x844` | منفذ عرض واحد على الأقل. |
| `checks` | الفحوص الثمانية كلها ممكنة | أي مجموعة فرعية من رايات الفحص. |
| `budgets` | `{ "lcpMs": 2500, "cls": 0.1 }` | `lcpMs` موجب، 120000 على الأكثر؛ `cls` من 0 إلى 10. |
| `links` | `{ "maxPages": 25, "maxDepth": 2, "concurrency": 4 }` | الصفحات 1 إلى 500، والعمق 0 إلى 10، والتزامن 1 إلى 16. |
| `requiredLandmarks` | `["main"]` | اسم واحد على الأقل أو محدّد CSS. |
| `reportDir` | `.assay` | يُحل نسبةً إلى ملف الإعدادات. |

يحتاج منفذ العرض `name` (من 1 إلى 40 حرفًا)، و`width` (320 إلى 7680)، و`height`
(240 إلى 4320). ويجب أن يبدأ المسار بـ`/` وألا يحتوي مسافات.

## الأهداف

```json
{
  "name": "app",
  "baseUrl": "https://app.example.com",
  "paths": ["/", "/pricing"],
  "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
  "checks": { "screenshot": false },
  "budgets": { "lcpMs": 3000, "cls": 0.05 },
  "retries": 2,
  "timeoutMs": 45000,
  "optional": false,
  "expectedTitle": "Example app",
  "requiredLandmarks": ["main", "nav"],
  "serve": { "root": "./site", "port": 0, "routes": [] },
  "contract": { "openapi": "./openapi.json", "cases": [] }
}
```

| الحقل | مطلوب | المعنى |
| --- | --- | --- |
| `name` | نعم | معرّف يطابق `[a-zA-Z0-9][a-zA-Z0-9._-]*`، 60 حرفًا على الأكثر. فريد في الملف. |
| `baseUrl` | نعم | عنوان URL مطلق. وتُزال الشرطة المائلة اللاحقة بعد الحل. |
| `paths` | لا | مسار واحد على الأقل؛ الافتراضي `["/"]`. وتُزال التكرارات. |
| `viewports` | لا | تتجاوز الملف الشخصي والقيم الافتراضية. ويجب أن تكون الأسماء فريدة داخل الهدف. |
| `checks` | لا | تُدمج فوق رايات الفحص في الملف الشخصي والافتراضية. |
| `budgets` | لا | تُدمج فوق ميزانيات الملف الشخصي والافتراضية. |
| `retries` | لا | يتجاوز عدد إعادة المحاولة في الملف الشخصي والافتراضي. |
| `timeoutMs` | لا | يتجاوز مهلة الملف الشخصي والافتراضية. |
| `optional` | لا | عندما يكون `true` يُتجاوز الهدف غير القابل للوصول بدل أن يفشل. الافتراضي `false`. |
| `expectedTitle` | لا | العنوان الدقيق الذي يشترطه فحص `title`. |
| `requiredLandmarks` | لا | يستبدل القائمة الافتراضية لهذا الهدف. |
| `serve` | لا | يشغّل خادمًا ثابتًا محليًا لهذا الهدف. |
| `contract` | لا | حالات عقد HTTP ومستند OpenAPI اختياري. |

حقول `serve`:

| الحقل | الافتراضي | المعنى |
| --- | --- | --- |
| `root` | مطلوب | الدليل الذي يقدّمه خادم Bun المدمج، ويُحل مقابل ملف الإعدادات. |
| `port` | `0` | `0` يختار منفذًا عشوائيًا ويعيد كتابة `baseUrl`. والمنفذ الثابت يجب أن يطابق منفذ `baseUrl`. |
| `routes` | `[]` | استجابات وهمية مضمّنة تُفحص قبل النظام الملفي. |

للمسار `path`، و`method` (`GET`، `POST`، `PUT`، `PATCH`، `DELETE`، `HEAD`)،
و`status` (100 إلى 599)، و`body` أو `json`، و`headers` اختيارية. وعند وجود
`json` يتقدم على `body` ويضبط `content-type: application/json; charset=utf-8`.

## حالات العقد

```json
{
  "name": "health",
  "method": "GET",
  "path": "/api/health",
  "expectStatus": 200,
  "jsonBody": null,
  "headers": { "accept": "application/json" },
  "assertions": [
    { "type": "json", "pointer": "/status", "equals": "ok" },
    { "type": "header", "name": "content-type", "equals": "application/json; charset=utf-8" },
    { "type": "bodyContains", "value": "1.0.0" }
  ]
}
```

`name` فريد داخل الهدف، و`expectStatus` قيمته الافتراضية `200`، و`assertions`
قيمتها الافتراضية قائمة فارغة. أنواع التأكيد:

| النوع | الحقول | ينجح عندما |
| --- | --- | --- |
| `json` | `pointer`، `equals` | يُحل مؤشر RFC 6901 وتكون قيمته متساوية بعمق. |
| `header` | `name`، `equals` | تساوي ترويسة الاستجابة السلسلة تمامًا. |
| `bodyContains` | `value` | يحتوي نص جسم الاستجابة السلسلة الفرعية. |

عند ضبط `contract.openapi` تُشتق العملية التي لا حالة صريحة لها من المستند،
باستخدام أول حالة 2xx معلنة. ولا تُشتق العمليات بلا حالة 2xx معلنة. ويُتحقق من
استجابات JSON مقابل مجموعة فرعية من مخطط JSON: `$ref` داخل المستند نفسه،
و`type`، و`required`، و`properties`، و`items`، و`enum`، و`const`، و`nullable`،
و`allOf`، و`oneOf`، و`anyOf`، و`minimum`، و`maximum`، و`minItems`، و`minLength`،
و`pattern`. وتُتجاهل الكلمات المفتاحية غير المدعومة.

## الملفات الشخصية

```json
{
  "app": {
    "targets": ["app"],
    "reportDir": ".assay/app",
    "retries": 1,
    "timeoutMs": 30000,
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "checks": { "a11y": true },
    "budgets": { "lcpMs": 2500 },
    "requiredLandmarks": ["main"]
  }
}
```

يجوز للملف الشخصي ضبط `targets` (هدف واحد على الأقل)، و`viewports`، و`checks`،
و`budgets`، و`retries`، و`timeoutMs`، و`requiredLandmarks`، و`reportDir`. وتُرفض
المراجع إلى أهداف مجهولة. وإذا غاب `targets` يُشغَّل كل هدف.

ترتيب الحل:

- `viewports` و`retries` و`timeoutMs` و`budgets` و`requiredLandmarks`: الهدف، ثم
  الملف الشخصي، ثم القيم الافتراضية.
- `checks`: دمج سطحي للقيم الافتراضية والملف الشخصي والهدف، فيستطيع هدف إيقاف
  فحص واحد دون إعادة ذكر البقية.
- `reportDir`: قيمة الملف الشخصي إن وُجدت، وإلا الافتراضي. و`--out` يتجاوز
  الاثنين ويُحل مقابل دليل العمل.

يعرّف المستودع ثلاثة ملفات شخصية:

| الملف الشخصي | الهدف | الغرض |
| --- | --- | --- |
| `fixture` | `fixture` | نجاح محلي: ثلاث صفحات نظيفة عند منفذَي عرض، مع عقد API الوهمي. |
| `broken` | `fixture-broken` | فشل مقصود: صفحة واحدة تحمل كل عيب قابل للكشف. تخرج بـ`1`. |
| `live` | `live-site` | جولة شبكة اختيارية على `https://sifr.is-a.dev`. |

## الأوامر والخيارات

```
assay run       [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay a11y      [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay links     [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay contract  [--config <path>] [--profile <name>] [--out <dir>] [--verbose]
assay report    --input <results.json> [--out <dir>]
assay --help | --version
```

| الخيار | المعنى |
| --- | --- |
| `--config <path>` | ملف الإعدادات. الافتراضي `assay.config.json`. |
| `--profile <name>` | الملف الشخصي المراد تنفيذه. مطلوب عند تعريف أكثر من ملف شخصي. |
| `--out <dir>` | دليل التقارير، يُحل مقابل دليل العمل. يتجاوز `reportDir`. |
| `--input <path>` | نتيجة محفوظة لـ`assay report`. الافتراضي `.assay/results.json`. |
| `--verbose` | يطبع الفحوص الناجحة إلى جانب الفاشلة. |

ينفّذ `run` كل فحص صفحة ممكن وأي عقد مضبوط. ويشغّل `a11y` axe فقط. ويجري `links`
زحف HTTP من عنوان الهدف الأساسي. ويشغّل `contract` حالات العقد فقط. ويولّد
`report` نتيجة محفوظة بلا متصفح.

رموز الخروج جزء من الواجهة وموثّقة في [exit-codes.md](exit-codes.md).

## إعادة المحاولة

يعدّ `retries` المحاولات الإضافية، فـ`1` يعني محاولتين على الأكثر. والتأخير قبل
المحاولة `n + 1` هو `retryDelayMs * 2^(n - 1)`، بسقف 20 ثانية. وتُطبَّق إعادة
المحاولة على إخفاقات النقل: مهلات التنقل وأخطاء الاتصال، وإخفاقات الفحص
التمهيدي، ومهلات طلب العقد وأخطاء اتصاله. ولا تُعاد أبدًا حالة تأكيد حتمية فاشلة.

## مثال

```json
{
  "version": 1,
  "defaults": {
    "viewports": [{ "name": "desktop", "width": 1280, "height": 800 }],
    "budgets": { "lcpMs": 2500, "cls": 0.1 }
  },
  "targets": [
    {
      "name": "preview",
      "baseUrl": "https://preview.example.com",
      "paths": ["/", "/pricing"],
      "requiredLandmarks": ["main", "nav"],
      "contract": {
        "cases": [
          {
            "name": "health",
            "method": "GET",
            "path": "/api/health",
            "expectStatus": 200,
            "assertions": [{ "type": "json", "pointer": "/status", "equals": "ok" }]
          }
        ]
      }
    }
  ],
  "profiles": {
    "preview": { "targets": ["preview"], "reportDir": ".assay/preview" }
  }
}
```
</div>
