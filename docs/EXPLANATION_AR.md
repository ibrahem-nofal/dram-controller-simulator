# شرح مشروع محاكي متحكم SDRAM (الذاكرة المتزامنة)

> **SDRAM Controller Simulator** — مشروع مادة عمارة الحاسوب (Computer Architecture) وفق محاضرة `docs/lecture_4.md`.
> هذا الملف يشرح المشروع بالعربي بأسلوب مبسّط مع الحفاظ على المصطلحات التقنية بالإنجليزي، ويحتوي على:
> مخطط الكتل (Block Diagram)، جدول الأوامر، التوقيتات وأمثلة كاملة دورة بدورة، الـ Refresh والتحكيم، جدول ربط الكود بالعتاد (Hardware ↔ Code Mapping)، شرح شاشة Gate Level المتصلة (Full-screen) والـ Lecture Examples، سيناريو عرض جاهز أمام الدكتور، وأسئلة متوقعة مع إجاباتها.

---

## 1. الفكرة في ثلاث جمل

- الـ **SDRAM** (Synchronous DRAM) مثل الـ DRAM العادي: كل بت مخزَّن في مكثف صغير (capacitor) داخل خلية (cell) في مصفوفة **rows × columns**، والشحنة تتسرب مع الوقت لذلك يجب **refresh** لكل صف بشكل دوري وإلا ضاعت البيانات.
- الفرق أن الـ SDRAM **متزامنة**: لها طرف `CLK`، وكل الأوامر (`ACTIVE`, `READ`, `WRITE`, `PRECHARGE`, `AUTO REFRESH`, `MODE REGISTER SET`, `NOP`) تُعيَّن على **الـ rising edge** للساعة، وتُرمَّز بأربعة أطراف `CS_n RAS_n CAS_n WE_n` كأوامر **دورة واحدة** (وليست مستويات تبقى منخفضة).
- متحكم الـ SDRAM (**SDRAM Controller**) يقف **خارج** شريحة الـ SDRAM: يستقبل طلب الـ CPU (`REQ` + عنوان + بيانات) ويحوّله إلى أوامر وأعنوان على `A(11:0)` وبيانات على `D(7:0)`، مع **Mode Register** يحدد طول الـ burst (4 أو 8) و **CAS latency**، و**Column Address Counter** يولّد أعمدة الـ burst، و**Refresh Counter + Timer + Arbiter** للـ refresh. المشروع يحاكي كل ذلك **دورة بدورة** ويعرضه في المتصفح.

> في المحاكي: كل خطوة (`Step` / `step()`) = **حافة ساعة صاعدة واحدة** (دورة واحدة).

---

## 2. أساسيات الـ SDRAM التي يحتاجها المشروع

### 2.1 المصفوفة والعنوان

- الإعداد الافتراضي للمحاكي: **16 rows × 16 columns × 8 bits** = 256 خلية، كل خلية تحمل 8 بت (بايت واحد).
- عنوان الـ CPU المنطقي 8 بتات: `A[7:4]` = رقم الـ row، و `A[3:0]` = رقم الـ column.
- مثال: العنوان `0x3A` = `0011 1010` → row = `0011` = **3**، column = `1010` = **10**.
- المعادلة العامة:
  - `row = (A >> colBits) & (rowCount - 1)`
  - `col = A & (colCount - 1)`
- **لماذا نعرض 16×16 فقط بينما المحاضرة تقول `A(11:0)` و `D(7:0)`؟** المحاضرة تطلب مصفوفة 16×16 للوضوح مع تسمية النواقل الحقيقية `A(11:0)` (12 بت عنوان) و `D(7:0)` (8 بت بيانات). لذلك في الواجهة نسمّي ناقل العنوان `A(11:0)` وناقل البيانات `D(7:0)`، بينما القيم المنطقية المحاكاة (row/col 4 بتات لكل منهما) تُمدَّد بالأصفار إلى 12 بت، والـ data 8 بت. يمكن تغيير `rowBits` و `colBits` في الإعدادات من 2 إلى 5 بتات.

### 2.2 أوامر الـ SDRAM (جدول الحقيقة)

كل الأوامر تُعيَّن على **الـ rising edge** لـ `CLK`، والمستويات بالترتيب `CS_n RAS_n CAS_n WE_n` (`L` = 0، `H` = 1):

| الأمر | `CS_n` | `RAS_n` | `CAS_n` | `WE_n` | متى يرسله المتحكم في المحاكي؟ |
| --- | --- | --- | --- | --- | --- |
| `NOP` | L | H | H | H | في `IDLE`, `ROW_WAIT`, `CAS_WAIT`, `DATA`, `PRE_WAIT`, `REF_WAIT` |
| `ACTIVE` | L | L | H | H | حالة `ACTIVE`: عنوان الصف على `A(11:0)` |
| `READ` | L | H | L | H | حالة `COL_CMD` لعملية قراءة: عمود البداية على `A(11:0)` |
| `WRITE` | L | H | L | L | حالة `COL_CMD` لعملية كتابة: عمود البداية على `A(11:0)` |
| `PRECHARGE` | L | L | H | L | حالة `PRECHARGE`: إغلاق الصف المفتوح |
| `AUTO REFRESH` | L | L | L | H | حالة `AUTO_REFRESH`: صف الـ refresh من الـ refresh counter |
| `MODE REGISTER SET` | L | L | L | L | حالة `MODE_SET`: كلمة الـ mode register على `A(11:0)` |

ملاحظات مهمة:

- `CS_n` **منخفض دائماً** في جدول المحاضرة حتى مع `NOP` (`L H H H`)؛ لذلك في الـ Gate Level نربطه بثابت `0` (سلك tie low) بدلاً من بوابة NOT غير منطقية.
- `RAS_n` و `CAS_n` لم يعودا مستويين يبقيان منخفضين طوال العملية: كل أمر يستمر **دورة واحدة** فقط، والدورة التالية تعود الأطراف إلى `NOP` (`L H H H`) إلا إذا كان هناك أمر جديد.
- الترميز وفك الترميز في `src/core/commands.ts` (`COMMAND_TABLE`, `encodeCommand`, `decodeCommand`)، ومغطيان باختبارات `commands.test.ts`.

### 2.3 الإشارات والواجهات

| الإشارة | الاتجاه | المعنى في المشروع |
| --- | --- | --- |
| `CLK` | من المتحكم | الساعة؛ كل خطوة محاكاة = حافة صاعدة واحدة. |
| `CS_n` | من المتحكم | Chip Select (active-low) — منخفض دائماً لكل الأوامر. |
| `RAS_n` | من المتحكم | منخفض في أوامر `ACTIVE`, `PRECHARGE`, `AUTO REFRESH`, `MODE REGISTER SET`. |
| `CAS_n` | من المتحكم | منخفض في أوامر `READ`, `WRITE`, `AUTO REFRESH`, `MODE REGISTER SET`. |
| `WE_n` | من المتحكم | منخفض في أوامر `WRITE`, `PRECHARGE`, `MODE REGISTER SET`. |
| `A(11:0)` | من المتحكم | ناقل العنوان: الصف عند `ACTIVE`، العمود (ثم أعمدة الـ burst من الـ counter) عند `READ`/`WRITE`، صف الـ refresh عند `AUTO REFRESH`، أو كلمة الـ mode register عند `MRS`. |
| `D(7:0)` | ثنائي الاتجاه (tri-state) | الكتابة: المتحكم يقود البايت في كل beats الـ burst. القراءة: الـ SDRAM يقود بايتات الخلايا. وفي غير ذلك **High-Z**. |
| `REQ` | من الـ CPU | طلب مستوى؛ يُلتقط عند الارتفاع مرة واحدة، ويجب أن يعود إلى 0 قبل قبول طلب جديد. |
| `R/W` | من الـ CPU | `1` = قراءة، `0` = كتابة (الـ core يمثله `rw: 'read' \| 'write'`). |
| `ADDR` | من الـ CPU | عنوان 8 بت افتراضياً (`rowBits + colBits`). |
| `DATA_IN` / `DATA_OUT`, `ACK` | من/إلى الـ CPU | بيانات الكتابة، ونتيجة القراءة (أول beat)، و `ACK` نبضة دورة واحدة على **آخر beat** في الـ burst. |
| `READY`, `BUSY`, `ACTIVE`, `REFRESHING`, `REFRESH_PENDING` | حالة | إشارات الحالة: `READY = !BUSY`، و `ACTIVE` أثناء خدمة قراءة/كتابة، و `REFRESHING` أثناء الـ refresh، و `REFRESH_PENDING` عندما ينتهي المؤقت وينتظر الـ refresh دورَه. |

### 2.4 الـ Burst و Mode Register و Column Address Counter

- **Burst**: بعد أمر `READ` أو `WRITE` لعنوان عمود بداية، تنقل الـ SDRAM عدة بايتات متتالية (4 أو 8) من/إلى أعمدة متتالية دون إرسال أوامر جديدة. العمود التالي يزيد داخل نفس الصف ويلف عند نهاية الصف (`(col + beat - 1) % colCount`).
- **Mode Register**: يُحمَّل بأمر `MODE REGISTER SET`، وكلمته في المشروع:
  - `A[2:0]` = كود طول الـ burst: `010` = 4، `011` = 8.
  - `A[6:4]` = CAS latency.
  - القيم الافتراضية: `BL4 / CL2` = `0x22`، و `BL8 / CL2` = `0x23`.
- **قيمة البداية**: الـ mode register يبدأ عند التشغيل على `BL4 / CL2`. إذا كانت الإعدادات الحالية تطلب `burstLength` أو `casLatency` مختلفين، فأول عملية وصول ترسل `MODE REGISTER SET` (حالة `MODE_SET`) **قبل** `ACTIVE`، ثم لا يُعاد إرساله في العمليات التالية. عند `Apply & reset` يعود الـ mode register إلى `BL4 / CL2`.
- **CAS Latency (CL)**: عدد الدورات من أمر `READ` حتى أول beat بيانات (افتراضياً 2).
- **Write Latency = 0**: الكتابة تبدأ من دورة أمر `WRITE` نفسها (أول beat في نفس دورة `WRITE`).
- **Column Address Counter**: يبدأ من عمود البداية المكتوب على `A(11:0)` في دورة `COL_CMD`، ثم يزيد مع كل beat. يظهر في المخطط الزمني (`COL CTR`)، وفي مخطط الكتل، وفي الـ Gate Level (كأحد مدخلات Address Mux).

### 2.5 الـ Refresh

- الشحنة تتسرب، لذلك يجب تحديث كل صف (قراءة وإعادة شحن) خلال **retention time**. في المشروع: `retentionLimitCycles = 800` دورة، والصف الذي لا يُلمس يتلف عند العمر **801**.
- في الـ SDRAM يُستخدم أمر **`AUTO REFRESH`** (`L L L H`) مع عنوان الصف المأخوذ من **Refresh Counter** عبر **Row Address Mux**. الـ SDRAM تتولى داخلياً توليد صفوف الـ refresh الداخلية، والمتحكم يرسل الأمر ويحترم زمن التعافي **`tRFC`** (افتراضياً 9 دورات).
- الـ refresh **لا يقاطع أبداً** burst جارياً، وله **أولوية** على أي طلب CPU جديد عندما يكون المتحكم في `IDLE`.

---

## 3. المخطط العام للمشروع (Block Diagram)

المتحكم **خارج** الـ SDRAM، والكتل الداخلية للـ SDRAM كما في المحاضرة بالضبط:

```mermaid
flowchart LR
    subgraph CTRL["SDRAM Controller (outside the SDRAM)"]
        CPU["CPU interface<br/>REQ · R/W · ADDR · DATA_IN · DATA_OUT · ACK"]
        ARB["Arbiter<br/>refresh pending > CPU"]
        FSM["Control logic (FSM)<br/>MODE_SET · ACTIVE · ROW_WAIT · COL_CMD<br/>CAS_WAIT · DATA · PRECHARGE · PRE_WAIT<br/>AUTO_REFRESH · REF_WAIT"]
        ENC["Command encoder<br/>CS_n · RAS_n · CAS_n · WE_n"]
        TMR["Refresh timer<br/>countdown → pending"]
        LIVE["Status / Live interface<br/>READY · BUSY · ACTIVE · REFRESHING · REF_PENDING"]
    end

    subgraph CHIP["SDRAM (commands sampled on rising CLK)"]
        AREG["Address register<br/>A(11:0) latch"]
        CL["Control logic<br/>command decoder"]
        RMUX["Row address mux<br/>row / refresh"]
        RC["Refresh counter<br/>0 … 15"]
        RL["Row address latches<br/>hold open row"]
        RD["Row decoder<br/>one-hot word line"]
        ARR["Memory cell array<br/>16 × 16 × 8-bit cells"]
        CC["Column address counter<br/>start col · ++"]
        CD["Column decoder<br/>select bit line"]
        IO["I/O logic<br/>data path · sense amps"]
        DIN["Data input register<br/>D(7:0) write data"]
        DOUT["Data output register<br/>D(7:0) read data"]
    end

    CPU -->|"request"| ARB
    TMR -->|"refresh pending"| ARB
    ARB -->|"grant"| FSM
    FSM -->|"row / column / refresh / mode select"| AREG
    AREG --> CL
    AREG --> RMUX
    AREG --> CC
    RC --> RMUX
    RC -->|"refresh row"| RMUX
    RMUX --> RL
    RL --> RD
    RD -->|"word line"| ARR
    CC --> CD
    CD --> IO
    ARR <-->|"bit lines"| IO
    DIN --> IO
    IO --> DOUT
    CPU -->|"D(7:0) write"| DIN
    DOUT -->|"D(7:0) read"| CPU
    FSM --> ENC
    ENC -->|"CLK · CS_n · WE_n · RAS_n · CAS_n"| CL
    FSM <-->|"ACK + read data"| CPU
    FSM --> LIVE
```

**شرح مختصر للكتل:**

- **Controller (خارج الشريحة):**
  - **CPU interface:** يستقبل `REQ` والعنوان والبيانات، ويعيد `ACK` ونتيجة القراءة.
  - **Arbiter:** يعمل في `IDLE` فقط: إذا كان هناك refresh معلّق (`refresh.pending` و `refreshEnabled`) يمنحه الأولوية، وإلا يمنح طلب الـ CPU المنتظر (`cpu.pending`).
  - **Control logic (FSM):** آلة حالة واحدة تمر بحالات الوصول والـ refresh وتحدد الأمر في كل دورة.
  - **Command encoder:** يحوّل حالة الـ FSM والعملية إلى الأطراف الأربعة `CS_n RAS_n CAS_n WE_n`.
  - **Refresh timer:** عدّاد تنازلي؛ عند وصوله 0 يصبح هناك refresh في الانتظار.
  - **Status / Live interface:** يعرض القيم الحية للأطراف والحالة.
- **SDRAM (داخل الشريحة):**
  - **Address register:** يلتقط `A(11:0)` عند الحافة الصاعدة.
  - **Control logic:** يفكّ الأمر من `CS_n/RAS_n/CAS_n/WE_n`.
  - **Row address mux:** يختار بين عنوان الصف القادم من الـ Address register ورقم صف الـ refresh القادم من الـ Refresh counter.
  - **Row address latches:** تحفظ الصف المفتوح حالياً (row open).
  - **Row decoder:** يحوّل الصف إلى **word line** واحد فقط (one-hot) لفتح ذلك الصف في المصفوفة.
  - **Memory cell array:** 16×16 خلية × 8 بت.
  - **Column address counter:** يبدأ من عمود البداية ويزيد تلقائياً مع كل beat في الـ burst.
  - **Column decoder:** يختار أعمدة/bit lines المناسبة.
  - **I/O logic:** يتحكم في مسار البيانات بين المصفوفة ومسجّلات الإدخال/الإخراج (قراءة/كتابة، واتجاه الناقل).
  - **Data input register / Data output register:** يمرّ منهما `D(7:0)` للكتابة والقراءة.

---

## 4. مسار الوصول (Burst Read / Write) خطوة بخطوة

### 4.1 الحالات ومددها

```
IDLE → [MODE_SET(1)] → ACTIVE(1) → ROW_WAIT(tRCD-1) → COL_CMD(1)
     → [CAS_WAIT(CL-1) للقراءة فقط] → DATA(dataRead | dataWrite)
     → PRECHARGE(1) → PRE_WAIT(tRP-1) → IDLE
```

المعادلات المشتقة في `deriveConfig()` (كل الإزاحات من دورة `ACTIVE` وتبدأ من 0):

```
tRC              = max(tRAS + tRP, tRCD + CL + BL)
prechargeOffset  = tRC - tRP
rowWait          = tRCD - 1
casWait          = CL - 1
burstStart(قراءة) = tRCD + CL          burstStart(كتابة) = tRCD
ACK(قراءة)        = tRCD + CL + BL - 1   ACK(كتابة)        = tRCD + BL - 1
dataRead         = prechargeOffset - (tRCD + CL)
dataWrite        = prechargeOffset - (tRCD + 1)
preWait          = tRP - 1
idleOffset       = tRC
```

بالإعداد الافتراضي (`tCLK = 7.5 ns`, `tRCD = 2`, `CL = 2`, `tRAS = 6`, `tRP = 2`, `tRFC = 9`):

- **BL4:** `tRC = max(6+2, 2+2+4) = 8` دورات، `prechargeOffset = 6`، `rowWait = 1`، `casWait = 1`، `dataRead = 2`، `dataWrite = 3`، `preWait = 1`.
- **BL8:** `tRC = max(6+2, 2+2+8) = 12` دورة، `prechargeOffset = 10`، `dataRead = 6`، `dataWrite = 7`.

| الحالة | الدورات (BL4 / CL2) | الأمر | `A(11:0)` | `D(7:0)` | الوظيفة |
| --- | --- | --- | --- | --- | --- |
| `IDLE` | — | `NOP` | — | High-Z | التحكيم: refresh معلّق أولاً وإلا طلب CPU. إن اختلف الـ mode register عن الإعدادات يدخل `MODE_SET` وإلا `ACTIVE`. |
| `MODE_SET` | 1 | `MODE REGISTER SET` (L L L L) | كلمة الـ mode (`0x22` أو `0x23`) | High-Z | تحميل طول الـ burst و CAS latency في الـ mode register. يحدث فقط أول مرة إذا كانت القيم مختلفة. |
| `ACTIVE` | 1 | `ACTIVE` (L L H H) | عنوان الصف | High-Z | التقاط الصف في Row address latches وفتح word line واحدة في الـ Row decoder. |
| `ROW_WAIT` | `tRCD - 1` = 1 | `NOP` | — | High-Z | انتظار `tRCD` من `ACTIVE` إلى أمر العمود. |
| `COL_CMD` | 1 | `READ` (L H L H) أو `WRITE` (L H L L) | عمود البداية | كتابة: أول beat / قراءة: High-Z | بدء الـ burst؛ الـ column counter يبدأ من العمود. الكتابة تقود أول beat في نفس الدورة. |
| `CAS_WAIT` | `CL - 1` = 1 (قراءة فقط) | `NOP` | العمود | High-Z | انتظار CAS latency حتى أول beat قراءة. |
| `DATA` | `dataRead` = 2 / `dataWrite` = 3 | `NOP` | العمود التالي من الـ counter | بايتات الـ beats | تدفّق البيانات: الـ SDRAM يقود القراءة والمتحكم يقود الكتابة. كل beat يزيد الـ column counter. |
| `PRECHARGE` | 1 | `PRECHARGE` (L L H L) | — | beat إذا كان الـ burst ما زال يتدفق | إغلاق الصف. في القراءة يحدث أثناء تدفق بيانات الـ burst (pipeline). |
| `PRE_WAIT` | `tRP - 1` = 1 | `NOP` | العمود التالي إذا بقي beat | beat إذا بقي | انتظار `tRP`؛ يمكن أن يقع هنا آخر beat مع `ACK`. |
| `IDLE` | — | `NOP` | — | High-Z | انتهى الوصول؛ العملية التالية تُمنح في الحافة الصاعدة التالية. |

> **ملاحظة مهمة:** `ACK` نبضة دورة واحدة على **آخر beat** (`beat === burstLength`) وليست مرتبطة بحالة `DONE` منفصلة كما في الـ DRAM غير المتزامن. تدفق الـ beats يُحسب من `burstStartCycle` و `burstLength` و `casLatency` المخزنة في الـ transaction، ولهذا يمكن أن يستمر تسليم بيانات القراءة أثناء `PRECHARGE` / `PRE_WAIT`.

### 4.2 مثال قراءة BL4: العنوان `0x3A` (row 3، الأعمدة 10–13 تحمل `A5, 11, 22, 33`)

`REQ` مرتفع من أول خطوة؛ المنح و `ACTIVE` يحدثان في نفس الحافة الصاعدة (الدورة 1).

| Cycle | الحالة | الأمر | `CS_n RAS_n CAS_n WE_n` | `A(11:0)` | `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 0 (Reset) | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |
| 1 | `ACTIVE` | `ACTIVE` | L L H H | row 3 | High-Z | 0 |
| 2 | `ROW_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 3 | `COL_CMD` | `READ` | L H L H | col 10 | High-Z | 0 |
| 4 | `CAS_WAIT` | `NOP` | L H H H | col 10 | High-Z | 0 |
| 5 | `DATA` | `NOP` | L H H H | col 10 | `0xA5` (beat 1، الـ SDRAM) | 0 |
| 6 | `DATA` | `NOP` | L H H H | col 11 | `0x11` (beat 2) | 0 |
| 7 | `PRECHARGE` | `PRECHARGE` | L L H L | — | `0x22` (beat 3) | 0 |
| 8 | `PRE_WAIT` | `NOP` | L H H H | col 13 | `0x33` (beat 4) | **1** |
| 9 | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |

- البيانات تظهر على الحواف الصاعدة للدورات **5, 6, 7, 8** (`READ` في 3 + CAS latency 2).
- `ACK` يرتفع في الدورة **8** فقط، و `PRECHARGE` في الدورة **7** تتداخل مع بقية بيانات القراءة.
- `tRC = 8` دورات من `ACTIVE` (الدورة 1) إلى دورة `IDLE` (الدورة 9).

### 4.3 مثال كتابة BL4: كتابة `0xA5` إلى `0x3A` (row 3، الأعمدة 10–13)

| Cycle | الحالة | الأمر | `CS_n RAS_n CAS_n WE_n` | `A(11:0)` | `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 0 (Reset) | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |
| 1 | `ACTIVE` | `ACTIVE` | L L H H | row 3 | High-Z | 0 |
| 2 | `ROW_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 3 | `COL_CMD` | `WRITE` | L H L L | col 10 | `0xA5` (beat 1، المتحكم) | 0 |
| 4 | `DATA` | `NOP` | L H H H | col 11 | `0xA5` (beat 2) | 0 |
| 5 | `DATA` | `NOP` | L H H H | col 12 | `0xA5` (beat 3) | 0 |
| 6 | `DATA` | `NOP` | L H H H | col 13 | `0xA5` (beat 4) | **1** |
| 7 | `PRECHARGE` | `PRECHARGE` | L L H L | — | High-Z | 0 |
| 8 | `PRE_WAIT` | `NOP` | L H H H | — | High-Z | 0 |
| 9 | `IDLE` | `NOP` | L H H H | — | High-Z | 0 |

- beats الكتابة على الدورات **3, 4, 5, 6** (write latency = 0) وتملأ الأعمدة 10–13 بالقيمة `0xA5`.
- كل beat يُكتب في دورته، و `ACK` على آخر beat في الدورة **6**، ثم `PRECHARGE` في 7 و `IDLE` في 9.
- الفرق الأساسي بين القراءة والكتابة: الكتابة بلا `CAS_WAIT` وتبدأ البيانات فوراً مع أمر `WRITE`، لذلك `ACK` الكتابة يسبق `ACK` القراءة بدورتين بالإعداد الافتراضي.

### 4.4 مثال BL8 مع `MODE REGISTER SET`

عند `burstLength = 8` (والـ mode register ما زال على قيمة التشغيل `BL4 / CL2`)، أول عملية وصول تبدأ بـ `MODE_SET`:

| Cycle | الحالة | الأمر | `A(11:0)` | قراءة `D(7:0)` | كتابة `D(7:0)` | `ACK` |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `MODE_SET` | `MODE REGISTER SET` (L L L L) | `0x23` (BL8, CL2) | High-Z | High-Z | 0 |
| 2 | `ACTIVE` | `ACTIVE` | row | High-Z | High-Z | 0 |
| 3 | `ROW_WAIT` | `NOP` | — | High-Z | High-Z | 0 |
| 4 | `COL_CMD` | `READ` / `WRITE` | عمود البداية | High-Z | beat 1 | 0 |
| 5 | `CAS_WAIT` / `DATA` | `NOP` | العمود | High-Z | beat 2 | 0 |
| 6–11 | `DATA` | `NOP` | الأعمدة التالية | beats 1–6 | beats 3–8 | 0 |
| 12 | `PRECHARGE` | `PRECHARGE` | — | beat 7 | High-Z | 0 |
| 13 | `PRE_WAIT` | `NOP` | آخر عمود | beat 8 | High-Z | **1** للقراءة / 0 للكتابة |
| 14 | `IDLE` | `NOP` | — | High-Z | High-Z | 0 |

- **قراءة BL8:** beats على الدورات 6–13، `ACK` في 13، `PRECHARGE` في 12. `tRC = 12` دورة من `ACTIVE` (2) إلى `IDLE` (14).
- **كتابة BL8:** beats على الدورات 4–11، `ACK` في 11، `PRECHARGE` في 12، `IDLE` في 14.
- بعد تحميل الـ mode register لا يُرسل `MRS` مرة أخرى في العمليات التالية حتى يتم تطبيق إعدادات جديدة (Reset / Apply & reset) فتعود قيمة التشغيل `BL4 / CL2`.

---

## 5. الـ Refresh: AUTO REFRESH و Timer و Counter

### 5.1 حالات الـ Refresh

```
IDLE → AUTO_REFRESH(1) → REF_WAIT(tRFC - 1) → IDLE
```

| الحالة | الدورات (tRFC = 9) | الأمر | `A(11:0)` | `D(7:0)` | ماذا يحدث؟ |
| --- | --- | --- | --- | --- | --- |
| `AUTO_REFRESH` | 1 | `AUTO REFRESH` (L L L H) | صف الـ refresh من الـ refresh counter عبر الـ row mux | High-Z | الـ SDRAM تلتقط الأمر وعنوان الصف على الحافة الصاعدة. يُعاد تحميل المؤقت إلى `refreshIntervalCycles`. |
| `REF_WAIT` | `tRFC - 1` = 8 | `NOP` | — | High-Z | زمن التعافي. في **آخر دورة** `REF_WAIT` تكون نبضة الزيادة (increment pulse) مرتفعة، فتلتقط الـ D flip-flops القيمة `Q + 1` على الحافة التالية. |
| `IDLE` | — | `NOP` | — | High-Z | يزيد الـ row counter `(rowCounter + 1) % rowCount`، ويزيد `refreshesCompleted`، ويُسجَّل آخر صف تم تحديثه. |

- لاحظ أن `AUTO REFRESH` أمر من دورة واحدة (`L L L H`)؛ `CAS_n` ينخفض في دورة الأمر فقط ثم يعود مرتفعاً في `REF_WAIT`. (ليست RAS-only refresh كما في الـ DRAM غير المتزامن.)
- الـ refresh counter يمر عبر **Row Address Mux** ليضع صف الـ refresh على `A(11:0)` تماماً كما في مخطط المحاضرة.

### 5.2 متى يبدأ الـ Refresh؟ (Timer + مثال زمني)

- عند الـ Reset: `countdown = refreshIntervalCycles` (افتراضياً **40** دورة).
- في كل دورة والـ refresh مفعّل ولا يوجد طلب معلّق بالفعل: `countdown--`.
- عندما يصل إلى 0: يصبح `pending = true` (يُسجَّل `REFRESH_DUE`).
- عندما يبدأ الـ refresh فعلياً من `IDLE`: يُعاد تحميل المؤقت إلى 40، ويُحفظ صف الـ refresh في `currentRow`.

**مثال زمني بالإعداد الافتراضي (بدون طلبات CPU):**

| Cycle | الحدث |
| --- | --- |
| 40 | `countdown` يصل 0 → `pending` → الـ Arbiter يمنح الـ refresh → `AUTO_REFRESH` (row 0 على `A`، `L L L H`) |
| 41–48 | `REF_WAIT` (8 دورات)؛ نبضة الزيادة مرتفعة في الدورة 48 |
| 49 | `IDLE`؛ الـ refresh counter أصبح 1 و `refreshesCompleted = 1` |
| 80 | `AUTO_REFRESH` التالي (row 1) |

إذن الـ refresh يتكرر كل **40 دورة**: 40، 80، 120، … ودورة كاملة على كل الصفوف الـ 16 تحتاج `16 × 40 = 640` دورة (منها `16 × 9 = 144` دورة للـ refresh نفسها). المؤقت يستمر في العد أثناء انشغال المتحكم؛ فإذا انتهى أثناء عملية وصول يبقى `pending` حتى يعود المتحكم إلى `IDLE`.

### 5.3 الحساب الواقعي للـ Refresh

حسب المحاضرة: **4096 rows** و **64 ms** و `tCLK = 7.5 ns`:

```
64 ms / 4096 rows = 15.625 µs       (الزمن بين كل refresh وآخر)
15.625 µs / 7.5 ns = 2083.33 cycles
→ التقريب للأسفل = 2083 cycles
2083 × 7.5 ns = 15.6225 µs → sweep كامل لـ 4096 صفاً ≈ 63.99 ms
```

- التقريب للأسفل يضمن أن الـ sweep كله ينتهي **قبل** انتهاء الـ 64 ms.
- في بطاقة **Refresh & math** في الواجهة يظهر هذا الحساب بجانب أرقام الإعداد الحالي (interval × rows، وتحويلها إلى µs/ms حسب `clockPeriodNs`).
- في تبويب **Lecture Examples** توجد آلة حاسبة Refresh بقيم مختلفة من المحاضرة: **128 ms** و **4096 rows** و **60 ns** → الفترة بين الـ refreshes = `128 ms / 4096 = 31.25 µs`، والزمن الكلي = `4096 × 60 ns = 245.76 µs` (حوالي 0.192% من نافذة الـ 128 ms).

**لماذا المحاكي يستخدم 40 و 800؟**

- لأن 2083 دورة × 16 صف = 33328 دورة تقريباً؛ مشاهدتها بالعين تستغرق وقتاً طويلاً.
- القيم الافتراضية (interval = 40، retention = 800) تجعل sweep كامل = `16 × 40 = 640 < 800`، والعملية الواحدة 8 دورات (BL4)، وفقدان البيانات يحدث عند الدورة 801 فيمكن مشاهدته في ثوانٍ (بسرعة 900 cycles/s).

---

## 6. قواعد التحكيم (Arbitration) — من يفوز؟

1. **الـ Refresh لا يقاطع أبداً** burst جارياً (ولا عملية وصول)، والعكس صحيح: عملية الوصول لا تقاطع refresh جارياً. الانتقال بين العمليات يحدث فقط عبر `IDLE`.
2. إذا كان هناك **refresh معلّق (pending)** وطلب **CPU منتظر** في نفس لحظة `IDLE` → **الأولوية للـ refresh**، ويبقى طلب الـ CPU في `cpu.pending`.
3. طلب الـ CPU الذي يصل أثناء انشغال المتحكم (في access أو refresh) **يُخزَّن** في `cpu.pending` وينتظر، ثم يُنفَّذ بعد العودة إلى `IDLE` (وبعد أي refresh معلّق).
4. يوجد **مكان واحد فقط** لطلب CPU منتظر (`cpu.pending`)، والواجهة تسمح بطلب واحد معلّق (outstanding) في كل مرة.
5. دورة الـ `IDLE` نفسها تفصل بين عمليتين: العملية التالية لا تبدأ إلا في الحافة الصاعدة التالية للعودة إلى `IDLE`.
6. **`REQ` مستوى (level):** المتحكم يلتقط الطلب عند ارتفاع `REQ` مرة واحدة، ولا يقبل طلباً جديداً حتى يرى `REQ = 0` في دورة واحدة على الأقل. لذلك ترفع الواجهة `REQ` حتى يأتي `ACK`، ثم تُنزله دورة واحدة قبل تقديم الطلب التالي.

**النتيجة العملية:** الـ CPU ينتظر على الأكثر مدة refresh واحدة (`tRFC = 9` دورات بالإعداد الافتراضي) إذا وصل أثناء refresh، ثم يبدأ وصله.

**قاعدة تصميمية إضافية (lazy MRS):** عند منح طلب CPU من `IDLE`، نقارن `modeRegister` الحالي بما تطلبه الإعدادات (`burstLength`, `casLatency`). إن اختلفا ندخل `MODE_SET` أولاً (دورة واحدة) ثم `ACTIVE`، وإلا ندخل `ACTIVE` مباشرة.

---

## 7. Retention وفقدان البيانات (Data Loss)

- لكل صف عدّاد عمر `rowAges[row]` يبدأ من 0، ويمثل عدد الدورات منذ آخر refresh أو access لهذا الصف.
- في كل دورة:
  - إذا كان الصف **مُستخدماً** (تم منح access له، أو بدأ refresh له، أو هو صف العملية الجارية حالياً بما في ذلك `PRECHARGE`/`PRE_WAIT`، أو هو صف الـ refresh الجاري خلال `AUTO_REFRESH`/`REF_WAIT`) → يعود عمره إلى **0**.
  - غير ذلك → يزيد عمره بمقدار 1.
- عندما يصل عمر صف لم يُلمس إلى `retentionLimitCycles + 1` (**801** بالإعداد الافتراضي) تُعلَّم **كل خلايا الصف** بأنها `corrupted = true`، ويُسجَّل حدث `RETENTION_EXPIRED`.
- **التلف دائم (sticky):** الـ refresh لا يُصلح الخلايا التالفة، والقراءة لا تُصلحها. قراءة خلية تالفة تُرجع القيمة المخزَّنة لكن مع تحذير `CORRUPT_READ` لكل beat تالف (والنتيجة `lastResult.corrupted = true` إذا كان أي beat في الـ burst تالفاً).
- **الكتابة (burst write) إلى خلية** تُصلح الخلايا التي يكتبها الـ burst فقط وتُعيد عمر الصف إلى 0؛ باقي الخلايا التالفة في نفس الصف تبقى تالفة.
- لماذا 801 وليس 800؟ لأن العمر عند 800 يعني أن الصف "لم يُلمس لمدة 800 دورة" وما زال ضمن الحد المسموح؛ أول دورة تتجاوز الحد هي 801 = `limit + 1`.
- مع الـ refresh المفعّل (الإعداد الافتراضي): كل صف يُحدَّث كل `16 × 40 = 640` دورة، والصف محمي أثناء الـ refresh (9 دورات)، لذلك أقصى عمر يصل إليه أي صف هو **631** — أقل بكثير من 801، فلا يحدث فقدان بيانات أبداً.
- عند **إيقاف الـ refresh** (زر `REF ON/OFF` أو `Automatic refresh` أو السيناريو الرابع): يتوقف المؤقت وتُلغى أي طلبية refresh معلّقة، لكن أي refresh جارٍ يُكمل حتى النهاية. إذا لم تُلمس الصفوف، تصل كلها إلى العمر 801 في الدورة **801** معاً وتتلف كل الخلايا الـ 256 (لأن كل الصفوف بدأت من العمر 0).

---

## 8. آلات الحساب في تبويب Lecture Examples

كل القيم الافتراضية تعطي أرقام المحاضرة بالضبط (MB عشرية = 10⁶ بايت، و µs = 10⁻⁶ ثانية):

### 8.1 Byte rate

- **Basic DRAM:** `1 B / 60 ns` = **16.67 MB/s**.
- **SDRAM burst 4:** `4 B / (8 × 7.5 ns)` = **66.67 MB/s** (8 دورات = tRC لـ BL4).
- **SDRAM burst 8:** `8 B / (12 × 7.5 ns)` = **88.89 MB/s** (12 دورة = tRC لـ BL8).
- **Full 2048-byte row:** `2048 B / ((2048 + 4) × 7.5 ns)` = **133.07 MB/s** (الـ overhead 4 دورات = tRCD + CL قبل أول beat).

الفكرة: الـ burst الأطول يوزّع تكلفة فتح الصف وأمر العمود على بيانات أكثر فيقترب من سقف بايت واحد لكل `tCLK` (133.33 MB/s).

### 8.2 Memory bandwidth

- **SDRAM (نقل واحد لكل دورة):** `133.33 MHz × 4 B = 533.33 MB/s` → تُعرض **533 MB/s** (بترويس الكسر).
- **DDR SDRAM (نقلان لكل دورة، على الحافتين):** `2 × 133.33 × 4 = 1066.67 MB/s` → تُعرض **1066 MB/s**.
- الحاسبة تسمح بتغيير `tCLK` وعرض ناقل البيانات (32 بت افتراضياً) وتعيد الحساب فوراً.

### 8.3 Refresh schedule

- **بين كل refresh وآخر:** `128 ms / 4096 rows` = **31.25 µs**.
- **الزمن الكلي للـ refresh:** `4096 × 60 ns` = **245.76 µs** (نسبة overhead ≈ 0.192% من 128 ms).
- تعرض أيضاً: الفترة بالدورات حسب `tCLK` الحالي في المحاكاة، وخط الأساس من المحاضرة `64 ms / 4096 = 15.625 µs → 2083 cycles`، وأرقام المحاكاة الحالية (`rows × interval`, `tRFC`).

### 8.4 مقارنة: Interleaved memory / DDR SDRAM / RDRAM

| | Interleaved memory | DDR SDRAM | RDRAM |
| --- | --- | --- | --- |
| الفكرة | توزيع العناوين المتتالية على banks مختلفة | نفس أوامر SDRAM لكن البيانات على حافتي الساعة | ناقل حزمي ضيق وعالي التردد (packet bus) |
| القوة | إخفاء زمن الوصول (latency hiding) وزيادة bandwidth الفعلية | مضاعفة الـ bandwidth (533 → 1066 MB/s) بتكلفة بسيطة | pin bandwidth عالٍ من قناة ضيقة وسريعة |
| العيوب | يحتاج banks متعددة وتوصيلات أعرض؛ الفائدة تعتمد على النمط | تعقيد إشارات وتوقيتات أضيق؛ ما زال محكوماً بـ tRCD/CL/tRP/tRAS | زمن وصول عالٍ، ملكية مغلقة وتكلفة عالية؛ خسر السوق لصالح DDR |

---

## 9. ربط الكود بالعتاد (Hardware ↔ Code Mapping)

### 9.1 من الضغطة إلى الحالة (Data Flow)

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant H as useSimulator (React hook)
    participant E as step(state, inputs) — Pure Core
    participant V as React Views (SVG / Grid / Log / Gates)

    U->>H: Click "Step" / Run / Preset
    H->>H: build SimInputs { req, rw, addr, data, refreshEnabled }
    H->>E: step(previousState, inputs)
    E-->>H: newState (object جديد، الحالة القديمة لم تتغير)
    H->>V: setState(newState)
    V-->>U: إعادة رسم المخططات والذاكرة والبوابات والسجل
```

### 9.2 جدول الربط

| المكوّن في العتاد (Hardware) | مكانه في الكود (File / Symbol) | التفاصيل |
| --- | --- | --- |
| جدول الأوامر وترميزها | `src/core/commands.ts` → `COMMAND_TABLE`, `COMMAND_ORDER`, `encodeCommand`, `decodeCommand` | `CommandName`, `CommandPins` (`csN, rasN, casN, weN`)، والدالة العكسية تعيد `null` لأي تركيبة غير معرّفة. |
| الإعدادات والتحقق | `src/core/config.ts` → `DEFAULT_CONFIG`, `CONFIG_LIMITS`, `validateConfig`, `assertValidConfig` | القيم الافتراضية والحدود المسموحة ورفض القيم غير الصالحة (مثل `tRAS < tRCD + 1` و `burstLength` ليس 4 أو 8). |
| توقيتات الحالات (Timing Generator) | `deriveConfig(config).access` و `.refresh` | `tRC = max(tRAS+tRP, tRCD+CL+BL)`، `prechargeOffset`، `rowWait`، `casWait`، `dataRead`، `dataWrite`، `preWait`، `burstStartOffset`، `ackOffset`، `idleOffset`، و `refresh { command: 1, wait: tRFC-1, idleOffset: tRFC }`. |
| الـ Mode Register | `encodeModeRegister`, `modeRegisterMatches`, `state.modeRegister` | `A[2:0]` = كود BL (`010`=4, `011`=8)، `A[6:4]` = CL → `0x22` / `0x23`. قيمة التشغيل `BL4/CL2` (`DEFAULT_MODE_REGISTER`). |
| Address Register و `A(11:0)` | `buildSignals()` في `src/core/engine.ts` → `signals.addressBus` | `source: 'row' / 'column' / 'refresh' / 'mode'`؛ الصف في `ACTIVE`، العمود في `COL_CMD`/`CAS_WAIT`، العمود التالي في `DATA`/`PRE_WAIT`، صف الـ refresh في `AUTO_REFRESH`، كلمة الـ mode في `MODE_SET`. |
| Column Address Counter | `signals.columnCounter` و `makeTransaction` (حساب `burstStartCycle`) | يبدأ من `col` ويزيد مع كل beat modulo `colCount`. |
| Control FSM | `src/core/engine.ts` → `step()` (الـ `switch (fsm.state)`) | الحالة في `state.fsm = { state, operation, elapsed, duration }`؛ 11 حالة: `IDLE, MODE_SET, ACTIVE, ROW_WAIT, COL_CMD, CAS_WAIT, DATA, PRECHARGE, PRE_WAIT, AUTO_REFRESH, REF_WAIT`. |
| Burst Pipeline (beats + ACK) | `step()` → القسم 4 (بعد الـ FSM) و `buildSignals()` | يحسب `beat = newCycle - burstStartCycle + 1`؛ الكتابة تستدعي `writeCell` لكل beat، والقراءة `readCell`؛ `ACK` عند `beat === burstLength`؛ `lastResult` يُحدَّث عند آخر beat. |
| Refresh Timer | `state.refresh.countdown` و `pending` (القسم 1 في `step`) | عدّاد تنازلي؛ عند 0 يصبح `pending`؛ يُعاد تحميله إلى `refreshIntervalCycles` عند منح الـ refresh. |
| Refresh Counter | `state.refresh.rowCounter`, `currentRow`, `lastRefreshedRow`, `refreshesCompleted` و `finishRefresh()` | يبدأ من 0، يزيد `(rowCounter + 1) % rowCount` عند انتهاء آخر دورة `REF_WAIT`. |
| Arbiter | `step()` → `case 'IDLE'` | `if (refresh.pending) … else if (cpu.pending) …` — الـ refresh أولاً، ثم فحص الحاجة إلى `MODE_SET`. |
| CPU Request Latch + REQ | `state.cpu = { pending, reqArmed }` في `step()`؛ البروتوكول في `src/ui/useSimulator.ts` (`outstandingRef`, `queuedRef`, `rearmPendingRef`) | الالتقاط عند ارتفاع `REQ`، وإعادة التسليح بعد رؤية `REQ = 0`. الواجهة تبقي `REQ` مرتفعاً حتى `ACK` ثم تُنزله دورة واحدة. |
| SDRAM Array والخلابا | `state.memory[row][col] = { value, corrupted }` و `src/core/memory.ts` → `readCell`, `writeCell`, `corruptRow` | كل عملية تعدّل نسخة جديدة (clone) من المصفوفة. `writeCell` تُصلح الخلية فقط؛ `corruptRow` تُعلّم الصف كاملاً. |
| Data Bus ثلاثي الحالة | `buildSignals()` → `signals.dataBus = { owner, value, beat }` | `owner: 'controller'` للكتابة، `'dram'` للقراءة، `null` = High-Z. يظهر في `BlockDiagram` و `TimingDiagram` والـ Live interface. |
| إشارات الخرج والحالة | `buildSignals()` → `Signals` | `command`, `commandPins`, `addressBus`, `columnCounter`, `csN/rasN/casN/weN`, `dataBus`, `ack`, `ready`, `busy`, `active`, `refreshing`, `refreshPending`, `refreshEnabled`. |
| Retention Timer (لكل صف) | `state.rowAges[]` في القسم 5 من `step()` | زيادة العمر للصفوف غير المحمية، وتصفير الصفوف المحمية، والتلف عند `retentionLimitCycles + 1`. |
| Gate-Level Netlist | `src/core/gates.ts` → `deriveGateNets`, `deriveAddressMux`, `deriveRowDecoder`, `deriveRefreshCounter`, `deriveArbiter`, `deriveCommandEncoder` + بوابات `gateNot/gateAnd/...` | دوال نقية تُشتق من `SimState` مباشرة (لا حالة بوابات منفصلة). |
| Gate-Level Circuit | `src/core/circuit.ts` → `buildCircuitModel` | يبني دائرة واحدة متصلة: 14 كتلة على أعمدة مراحل ثابتة، منافذ على الحواف (`edge` + `row`)، 31 سلكاً معنوناً بقيم 0/1 الحية، ونقاط توصيل للمروحيات (fan-out). |
| Gate-Level Layout | `src/ui/circuitLayout.ts` → `layoutCircuit`, `layoutCircuitCached`, `wirePath` | ELK يحدد إحداثيات y للكتل، ثم موجّه قنوات حتمي يحترم العناوين: مسارات متعامدة فقط، أقواس hop عند التقاطع، نقاط junction عند التفرع، وتخزين مؤقت حسب `layoutKey` (لا يُعاد الحساب مع كل دورة). `GateLevel.tsx` يرسم النموذج والتخطيط مع التكبير/التحريك/الـ minimap والنبضات. |
| Waveform Recorder | `state.trace` (آخر 96 عيّنة، `TRACE_LIMIT`) | كل عيّنة `{ cycle, fsm, signals }`؛ تُرسم في `TimingDiagram.tsx` (آخر 38 دورة، وتتوسع عند التكبير). |
| Event Logger | `state.log` (آخر 240 حدثاً، `LOG_LIMIT`) | `LogKind` مثل `RESET, REFRESH_DUE, CPU_REQ, ARB_REFRESH, ARB_ACCESS, MODE_SET, ACCESS_START, TIMING, WRITE_COMMIT, READ_CAPTURE, CORRUPT_READ, ACK, PRECHARGE, REFRESH_START, REFRESH_ROW, IDLE, RETENTION_EXPIRED` — تُعرض في `EventLog.tsx`. |
| Highlighting للرسومات | `src/core/selectors.ts` → `getSelectedCell`, `getActiveBlocks`, `getActivePath`, `getMaStageLabel` | دوال قراءة فقط (read-only) تستخرج من الحالة ما تُبرزه المخططات (مثل نافذة أعمدة الـ burst). |
| حاسبات المحاضرة | `src/ui/components/LectureExamples.tsx` | ثلاث آلات حاسبة محلية الحالة (Byte rate, Bandwidth, Refresh) + مقارنة Interleaved / DDR / RDRAM؛ لا تعدّل حالة المحاكاة. |
| الواجهة (Views) | `src/ui/components/*.tsx` | لا تحتوي منطق محاكاة؛ ترسم `SimState` وترسل أوامر إلى `useSimulator`. |

### 9.3 ترتيب خطوات `step(state, inputs)` داخل `engine.ts`

1. **Refresh timer:** تحديث `countdown` / `pending` (أو إيقافهما وإلغاء الـ pending عند تعطيل الـ refresh).
2. **CPU latch:** إذا كان `REQ = 1` و `reqArmed` → التقاط الطلب في `cpu.pending`؛ إذا كان `REQ = 0` → `reqArmed = true`.
3. **FSM transition:** تنفيذ الحالة الحالية والانتقال إلى التالية:
   - في `IDLE`: منح الـ refresh المعلّق، وإلا منح طلب الـ CPU (مع `MODE_SET` أولاً إذا لزم).
   - في حالات الـ access: `ACTIVE → ROW_WAIT → COL_CMD → [CAS_WAIT] → DATA → PRECHARGE → PRE_WAIT → IDLE`.
   - في حالات الـ refresh: `AUTO_REFRESH → REF_WAIT → IDLE` مع زيادة الـ row counter في `finishRefresh()`.
4. **Burst pipeline:** توليد beats القراءة/الكتابة، استدعاء `writeCell`/`readCell`، رفع `ACK` وتحديث `lastResult` على آخر beat.
5. **Retention:** تحديث أعمار الصفوف وتطبيق التلف عند 801.
6. **Outputs + history:** توليد `signals` من الحالة الجديدة (بما فيها `encodeCommand`)، إضافة عيّنة إلى `trace` وحدث إلى `log`، وإرجاع `SimState` جديد.

### 9.4 لماذا هذا التصميم جيد؟

- **Core نقي (pure):** لا يعتمد على React ولا على الـ DOM، و `step` لا تعدّل الحالة القديمة أبداً (اختبار يجمّد الحالة بالكامل `Object.freeze` ويتأكد). نفس المدخلات تعطي دائماً نفس النتيجة (deterministic)، وهذا ما يجعل الاختبارات الـ 79 ممكنة وموثوقة.
- **الواجهة تعرض فقط:** أي معلومة تظهر على الشاشة مصدرها `SimState` أو `selectors` أو `gates.ts`، مما يمنع تناقضاً بين الرسم والمنطق.
- **الـ Gate Level مشتق من نفس الحالة:** لا توجد حالة بوابات منفصلة يمكن أن تختلف عن المحاكي؛ `gates.test.ts` يتحقق من تطابق الشبكات مع المحرك في كل دورة، و`circuit.test.ts` من نموذج الدائرة المتصلة، و`circuitLayout.test.ts` من التخطيط والموجّه.
- **قابلية التوسع:** يمكن استبدال الواجهة بالكامل أو تشغيل المحرك في Node أو في اختبارات دون لمس `src/core`.

---

## 10. أين أجد كل شيء في الواجهة؟

الواجهة شاشة واحدة (single-screen dashboard) مع شريط علوي ولوحات في المنتصف ودرج تفتيش (Inspector drawer) بخمسة تبويبات، بالإضافة إلى شاشة **Gate Level** كاملة الشاشة التي تُفتح من الشريط العلوي:

| اللوحة / التبويب | ماذا تعرض / تفعل؟ |
| --- | --- |
| **Top bar** | اسم المشروع، جملة شرح للدورة الحالية، رقم الدورة، أزرار فتح تبويبات الدرج (`Log`, `Examples`, `Settings`, `Refresh math`، وشريحة العنوان تفتح `Address`)، وزر **Gate level** لفتح شاشة الدائرة المتصلة كاملة الشاشة، وزر تبديل الوضع الليلي/النهاري. الصف الثاني: العنوان (HEX/BIN مع `0x`/`0b`)، البيانات، `Read`, `Write`, `Run/Pause`, `Step`, `Reset`، سرعة المحاكاة (1–1200 cycles/s)، أزرار السيناريوهات `P1`–`P4`، مفتاح `REF ON/OFF`، ومصابيح الحالة الخمسة. |
| **Status lamps** | `READY`, `BUSY`, `ACTIVE`, `REFRESHING`, `REF_PEND` (مع تلميح يشرح كل مصباح). |
| **Block diagram** (لوحة قابلة للتكبير) | المتحكم خارج الـ SDRAM والكتل الداخلية للـ SDRAM؛ الكتل النشطة تتوهج، وتظهر قيم `A(11:0)` و `D(7:0)` والأطراف في لوحة Live interface. |
| **FSM diagram** (قابلة للتكبير) | الحالات الـ 11 والانتقالات؛ الحالة الحالية والعملية و `elapsed/duration` مضوءة. |
| **Memory cell array** (قابلة للتكبير) | شبكة 16×16: الصف/العمود المستهدف، الخلية المحددة، **نافذة أعمدة الـ burst** مظللة، الصف الذي يُحدَّث الآن، عمر كل صف، والخلايا التالفة بلون تحذيري. الضغط على خلية ينسخ عنوانها إلى حقل الإدخال. |
| **Live Timing Diagram** (قابلة للتكبير) | آخر 38 دورة: `CLK, REQ, CMD, CS_n, RAS_n, CAS_n, WE_n, A(11:0), COL CTR, D(7:0), ACK, BUSY, REFRESHING, REF_PEND` + شريط الحالة؛ مرّر المؤشر على أي دورة لرؤية قيمها بالضبط. |
| **Inspector: Event log** | كل الأحداث بالترتيب الزمني (الأحدث أعلى) مع فلاتر: All / Access / Refresh / Warnings. |
| **Inspector: Lecture Examples** | ثلاث حاسبات قابلة للتعديل (Byte rate، Memory bandwidth، Refresh schedule) بزر `Reset defaults` + قسم مقارنة Interleaved / DDR / RDRAM. |
| **Inspector: Gate Level (شاشة كاملة)** | زر `Gate level` في الشريط العلوي يفتح مخططاً واحداً متصلاً لكل المتحكم: `CPU inputs` و`Refresh timer` ← `Arbiter` ← `Control FSM` ← `Command encoder` ← `SDRAM pins`، و`Control FSM` ← `Mux select` ← `Address mux` ← `Address pins`، و`Refresh counter` + `row/col/mode` ← `Address mux`، و`Control FSM` ← `Row decoder` ← `Memory array`، و`Control FSM` ← `Status logic` ← `Status pins`. أسلاك حية (أزرق = 1، رمادي = 0) مع جاكيت/لافتة بلون المجموعة، hop arcs، junction dots، تكبير/تحريك/`Fit`/minimap، وتوسيع `Address mux` (`×12 bits`) و`Row decoder` (`×16 word lines`) بالنقر. |
| **Inspector: Address** | تفكيك العنوان إلى بتات row و column بالألوان + قيمة `A(11:0)` الآن + مصدر العنوان. |
| **Inspector: Refresh & math** | مفتاح `Automatic refresh` وحالة المؤقت، إحصائيات الـ refresh، بطاقة الحساب الواقعي (64 ms / 4096 / 2083)، أرقام sweep/retention الحالية، وبطاقات السيناريوهات الأربعة. |
| **Inspector: Settings** | تعديل `rowBits, colBits, tRCD, CAS latency, burst length, tRAS, tRP, tRFC, refreshInterval, retentionLimit, clockPeriodNs` مع تحقق فوري، ملخص مشتق (`tRC`, ACTIVE → IDLE, AUTO REFRESH → IDLE, sweep)، وتحذير إذا كان sweep أطول من الـ retention، وزر `Apply & reset`. |

**اختصارات لوحة المفاتيح** (عندما لا يكون المؤشر داخل حقل إدخال ولا يوجد drawer/panel مفتوح): `Space` = تشغيل/إيقاف، `→` أو `S` = خطوة دورة واحدة، `R` = إعادة ضبط، `Esc` = إغلاق اللوحة المكبرة أو الدرج.

---

## 11. سيناريو العرض أمام الدكتور (6–7 دقائق)

> **قبل البدء:** شغّل `npm run dev` وافتح الرابط في المتصفح. ابدأ بالوضع الداكن (الافتراضي).

### (1) مقدمة سريعة (30 ثانية)

- «هذا محاكي لمتحكم SDRAM. الفرق عن الـ DRAM غير المتزامن أن كل الأوامر تُعيَّن على الـ rising edge للساعة وتُرمَّز على `CS_n RAS_n CAS_n WE_n` كأوامر دورة واحدة، والعنوان على `A(11:0)` والبيانات على `D(7:0)`. الـ SDRAM فيها Mode Register يحدد BL4/BL8 و CL، و Column Address Counter يولّد أعمدة الـ burst، و Refresh Counter مع Timer و Arbiter.»
- أشر إلى الشريط العلوي: `CYCLE #0`، والحالة `IDLE`، والمصابيح، ومفتاح `REF ON`.

### (2) كتابة Burst — Preset P1 (دقيقة)

1. اضغط **P1 (Write)** → تعمل المحاكاة بسرعة 4 cycles/s وتتوقف تلقائياً عند `ACK` في الدورة **#6**، والأعمدة 10–13 من الصف 3 أصبحت `A5`، وشبكة الذاكرة تظلل نافذة الأعمدة 10–13.
2. اضغط **Reset**، ثم **Step** خطوة بخطوة وأنت تشرح:
   - الدورة 1 `ACTIVE`: الأمر `L L H H` (`RAS_n = 0`) والصف 3 على `A(11:0)`.
   - الدورة 2 `ROW_WAIT`: `NOP` (`L H H H`).
   - الدورة 3 `COL_CMD` + `WRITE`: الأمر `L H L L` والعمود 10 على `A`، وأول beat `0xA5` على `D(7:0)`.
   - الدورات 4–6 `DATA`: العمود يزيد 11, 12, 13 عبر الـ column counter والبيانات `0xA5`؛ الدورة 6 آخر beat و **`ACK = 1`**.
   - الدورة 7 `PRECHARGE` (`L L H L`)، الدورة 8 `PRE_WAIT` (`NOP`)، الدورة 9 `IDLE`.
   - «`tRC = 8` دورات، و `ACK` في الدورة 6 لأن الكتابة تبدأ من دورة `WRITE` (write latency = 0).»

### (3) قراءة Burst — Preset P2 (30 ثانية)

- اضغط **P2 (Read)** → تتوقف عند `ACK` في الدورة **#8** والنتيجة `0xA5` من الصف 3 العمود 10 (الذي تمت تهيئته مسبقاً).
- **اشرح الفرق:** نفس `ACTIVE` (1) و `READ` (3) لكن `CAS latency = 2` تؤخر أول beat إلى الدورة **5**، والبيانات على 5, 6, 7, 8. في الدورات 5–8 الـ **SDRAM** هي التي تقود `D(7:0)`. `PRECHARGE` يحدث في الدورة **7** بينما آخر beatين (7 و 8) ما زالا يتدفقان، لأن بيانات الـ burst تأتي من pipeline مستقل. `ACK` في الدورة 8.

### (4) طلب CPU أثناء Refresh — Preset P3 (دقيقة)

- اضغط **P3 (Ref + CPU)** (السرعة 6 cycles/s). سيتوقف عند `ACK` في الدورة **#18**.
- **اشرح التسلسل من الـ Event Log:**
  - الدورة 1: المؤقت (الذي بدأ من 1) ينتهي → `AUTO REFRESH` للصف 0 (`L L L H`، row 0 على `A`).
  - الدورات 2–9: `REF_WAIT` (استمرار `tRFC = 9`). في الدورة 2 يصل طلب الـ CPU (قراءة `0x52` = row 5, col 2) فيُخزَّن في `cpu.pending` مع `BUSY = 1` و `REFRESHING = 1`؛ **الـ refresh لا يتوقف**.
  - الدورة 10: `IDLE` (لكن `BUSY` يبقى 1 لأن طلب الـ CPU منتظر). في نهاية هذه الدورة يزيد الـ refresh counter إلى 1.
  - الدورة 11: يبدأ طلب الـ CPU (`ACTIVE` للصف 5)، 12 `ROW_WAIT`، 13 `READ` للعمود 2، 14 `CAS_WAIT`، 15–18 بيانات (الأولى `0x3C` من الخلية المهيأة)، و18 **`ACK`**.
- الجملة المفتاحية: «الـ Refresh لم يُقاطَع، والـ CPU انتظر 9 دورات حتى انتهى، ثم حصل على دوره.»

### (5) فقدان البيانات بدون Refresh — Preset P4 (دقيقة)

1. اضغط **P4 (Data loss)** → تعمل بسرعة 900 cycles/s وتتوقف عند الدورة **#801**، وكل الخلايا الـ 256 تصبح حمراء (`corrupted`)، ويظهر 16 حدث `RETENTION_EXPIRED` في السجل، والمصباح `REF_PEND` غير مفعّل والمفتاح `REF OFF`.
2. **اشرح:** «من الدورة 0 إلى 800 الصفوف سليمة؛ عند 801 يتجاوز العمر الحد المسموح فتُعتبر بيانات كل صف تالفة. القيم القديمة ما زالت معروضة للتوضيح لكنها موسومة كبيانات مفقودة.»
3. **عرض إضافي سريع للإصلاح:** بعد التوقف اضغط على الخلية `R3, C10` (يصبح العنوان `0x3A`)، اكتب `5A` في حقل البيانات، ثم **Write** ثم شغّل/Step حتى `ACK` (الدورة 809) → تتحول الخلايا الأربع للأعمدة 10–13 إلى `0x5A` وتختفي عنها علامة التلف، بينما تبقى باقي الخلايا تالفة! (لأن الكتابة تُصلح فقط الخلايا التي يكتبها الـ burst.)

### (6) Gate Level — الدائرة المتصلة كاملة الشاشة (دقيقة ونصف)

- من الشريط العلوي اضغط **Gate level**. تُفتح شاشة كاملة بمخطط واحد متصل لكل المتحكم. الشريط العلوي داخل الشاشة فيه `cycle`، `FSM state`، `Run/Pause/Step/Reset`، سرعة التشغيل، `Animate`، وأزرار `+`/`-`/`Fit`؛ والشريط السفلي يشرح الدورة الحالية ومن يقود ماذا.
- **المسار من اليسار إلى اليمين:**
  - `CPU inputs` (REQ/RW/A/D) و`Refresh timer` ← `Arbiter` ← `Control FSM` ← `Command encoder` ← `SDRAM pins`.
  - `Control FSM` ← `Mux select` ← `Address mux` ← `Address pins`.
  - `Refresh counter` + `row/col/mode` من الـ CPU ← `Address mux`، ثم `Address mux` ← `Row decoder` ← `Memory array`.
  - `Control FSM` ← `Status logic` ← `Status pins` (`BUSY/ACTIVE/REFRESHING/READY`).
- اشرح أن الأسلاك حية: أزرق = 1 ورمادي = 0، والجاكيت/اللافتة الرقيقة بلون المجموعة (request/command/address/refresh/status) كما في الـ legend أعلى اليسار. كل سلك له لافتة واحدة فقط، والمسارات متعامدة مع hop arcs عند التقاطع وjunction dots عند التفرع.
- **تجربة مباشرة:** شغّل P1 أو اضغط Step وراقب النبضة تسير من المصدر إلى الوجهة ثم تتوهج الكتلة الوجهة. `Pause` تجمّد القيم، و`Step` تشغّل نبضة واحدة فقط. (مع `prefers-reduced-motion` يتحول التحديث إلى لون فقط.)
- **توسيع النواقل:** انقر `Address mux` فيتوسع في مكانه إلى 12 صفاً (`A0..A11` مع `(ext)` للبتات الممتدة)؛ وانقر `Row decoder` فيتوسع إلى 16 word line (`WL0..WL15`). النص يبقى مقروءاً (الحد الأدنى ≈ 12 px عند 1366×768). `Fit` أو `Esc` يعيدك للدائرة الكاملة، و`Esc` مرة أخرى يغلق الشاشة.
- **التكبير والتحريك:** عجلة الفأرة للتقريب/الإبعاد، السحب للتحريك، `+`/`-`/`Fit`، والـ minimap أسفل اليسار؛ والنقر على أي كتلة يقرّب إليها.
- اربط بالدروس: في `ACTIVE` يظهر الصف على `A` و`rowOpen` يفتح الـ decoder؛ في `COL_CMD` يتحول `sel` إلى العمود؛ في `AUTO_REFRESH` يظهر صف الـ refresh من الـ counter على `A`؛ وفي `MODE_SET` تظهر كلمة الـ mode (`0x22`/`0x23`).
- اختم: «`gates.test.ts` (18 اختباراً) يتحقق من تطابق الشبكات مع المحرك، و`circuit.test.ts` (11) يتحقق من نموذج الدائرة المتصلة، و`circuitLayout.test.ts` (5) يتحقق من التخطيط (لا تعارض لافتات/كتل/أسلاك، كل تقاطع له hop، وكل مسار متعامد) — الإجمالي 79 اختباراً في 9 ملفات.»

### (7) Lecture Examples — تبويب الحاسبات (دقيقة)

- افتح **Examples**:
  - Byte rate: القيم الافتراضية تعطي **16.67 / 66.67 / 88.89 / 133.07 MB/s**. غيّر `Clock period tCLK` إلى 10 ns → النتائج تتغير فوراً (مثلاً BL4 = 50.00 MB/s). اضغط `Reset defaults`.
  - Bandwidth: 533 MB/s لـ SDRAM و 1066 MB/s لـ DDR على ناقل 32-bit و 7.5 ns. غيّر عرض الناقل إلى 64 بت → 1066 / 2133 MB/s تقريباً (تظهر 1066 و 2133).
  - Refresh schedule: **31.25 µs** بين الـ refreshes و **245.76 µs** زمن كلي. غيّر عدد الصفوف إلى 8192 → 15.63 µs و 491.52 µs.
  - ثم مرّر إلى المقارنة: Interleaved memory (إخفاء latency عبر banks)، DDR SDRAM (نقل على الحافتين)، RDRAM (ناقل حزمي ضيق عالي التردد).

### (8) الإعدادات والتحقق — Settings (30 ثانية اختيارية)

1. افتح **Settings**، غيّر `tRAS` من 6 إلى **2** ثم اضغط **Apply & reset** → يظهر خطأ أحمر `tRAS must be at least tRCD + 1 = 3 so PRECHARGE follows the column command.` ولا يُطبَّق شيء.
2. `Load defaults` ثم غيّر `Burst length` إلى **8** → يظهر في الملخص `tRC: 12 cycles` و `ACTIVE → IDLE: 13 cycles` (لأن `idleOffset + 1 = 12 + 1`). بعد `Apply & reset` شغّل قراءة → أول دورة `MODE REGISTER SET` (`A = 0x23`)، ثم `ACTIVE` في الدورة 2، وبيانات القراءة في 6–13 و `ACK` في 13.
3. (اختياري) قلّل `Retention limit` إلى 100 مع ترك `Refresh interval` 40 → يظهر تحذير أن الـ sweep (`640`) أطول من الـ retention (101) وستفقد بعض الصفوف بياناتها رغم أن الـ refresh مفعّل.

### (9) الخاتمة (20 ثانية)

- «المحرك مكتوب كدوال نقية `step(state, inputs)` منفصلة تماماً عن الواجهة، ومغطى بـ **79 اختباراً** في 9 ملفات تشمل جدول الأوامر، توقيتات BL4/BL8 والـ MRS، الـ refresh والتحكيم، الـ retention، والـ Gate-Level netlists ونموذج الدائرة المتصلة وتخطيطها. والواجهة تعرض الحالة فقط.»
- اذكر أن الشرح الكامل في `docs/EXPLANATION_AR.md` والتشغيل عبر `npm install` ثم `npm run dev` والاختبارات عبر `npm test` والبناء عبر `npm run build`.

---

## 12. أسئلة متوقعة من الدكتور وإجاباتها

### س1: ما الفرق بين الـ DRAM غير المتزامن والـ SDRAM؟

- الـ DRAM غير المتزامن لا يملك `CLK`، ويعتمد على أطراف `RAS_n`/`CAS_n` كمستويات (أو حواف) مع `MA` و `OE_n`. أما الـ SDRAM فمتزامنة: كل الأوامر تُعيَّن على **الـ rising edge** لـ `CLK` وتُرمَّز على `CS_n RAS_n CAS_n WE_n` كأوامر **دورة واحدة**؛ `RAS_n` و `CAS_n` لم يعودا مستويين يبقيان منخفضين طوال العملية. كما أضافت الـ SDRAM الـ **Mode Register** (طول الـ burst و CAS latency) و **Column Address Counter** لتوليد أعمدة الـ burst تلقائياً.

### س2: لماذا `CS_n` منخفض دائماً حتى مع `NOP`؟

- لأن جدول المحاضرة يعرّف `NOP` بأنه `L H H H` (أي `CS_n = L` و `RAS_n = CAS_n = WE_n = H`). لذلك في المشروع `CS_n` مربوط بثابت 0 (سلك tie low) ولا توجد بوابة NOT له، بينما تتغير `RAS_n/CAS_n/WE_n` حسب الأمر. الـ Gate Level يعرض هذا صراحة.

### س3: اشرح `tRCD` و `CAS latency` و `tRAS` و `tRP` و `tRC` و `tRFC`.

- `tRCD`: من أمر `ACTIVE` إلى أمر `READ`/`WRITE` (افتراضياً 2 دورة: `ACTIVE` ثم `ROW_WAIT` ثم `COL_CMD`).
- `CAS latency (CL)`: من `READ` إلى أول beat بيانات (افتراضياً 2).
- `tRAS`: أقل مدة من `ACTIVE` إلى `PRECHARGE` (افتراضياً 6).
- `tRP`: زمن الـ precharge؛ `PRECHARGE` في دورة ثم `PRE_WAIT` بـ `tRP - 1` دورة (افتراضياً 2).
- `tRC`: زمن دورة الصف الكاملة = `max(tRAS + tRP, tRCD + CL + BL)` = **8** دورات لـ BL4 و **12** لـ BL8؛ و `PRECHARGE` يقع عند `tRC - tRP` من دورة `ACTIVE`.
- `tRFC`: زمن تعافي `AUTO REFRESH` (`AUTO_REFRESH` دورة + `REF_WAIT` بـ `tRFC - 1` دورة) = 9 دورات افتراضياً.

### س4: كيف يحدث `PRECHARGE` في الدورة 7 بينما بيانات القراءة تستمر حتى الدورة 8؟

- لأن بيانات الـ burst تُحسب من نافذة الـ burst المخزنة في الـ transaction (`burstStartCycle = activeCycle + tRCD + CL`، و `burstLength`)، وليس من حالة الـ FSM. حالة الـ FSM تنتقل من `DATA` إلى `PRECHARGE` في الدورة 7، لكن الـ SDRAM pipeline يستمر في إخراج beat 3 و beat 4 في الدورتين 7 و 8. هذا يسمح بأن يبدأ `PRECHARGE` مبكراً لتقليل `tRC` دون قطع البيانات. (ولهذا أيضاً `ACK` في الدورة 8 حيث تكون الحالة `PRE_WAIT`.)

### س5: كيف يولّد الـ Column Address Counter أعمدة الـ burst؟

- عند أمر `READ`/`WRITE` يُوضع عمود البداية على `A(11:0)` ويبدأ الـ counter منه. مع كل beat يزيد العنوان `(col + beat - 1) % colCount`، فإن بدأ من العمود 10 في BL4 تكون الأعمدة 10, 11, 12, 13؛ وإذا تجاوز نهاية الصف يلف إلى 0. في الـ Gate Level يظهر الـ counter كأحد مدخلات Address Mux الذي يختار العمود التالي كل دورة.

### س6: ما هو الـ Mode Register ومتى يُرسل `MODE REGISTER SET`؟

- هو سجل داخل الـ SDRAM يحدد **طول الـ burst** (4 أو 8) و **CAS latency**. في المشروع الكلمة على `A(11:0)`: `A[2:0]` = كود الـ BL (`010`=4، `011`=8) و `A[6:4]` = CL، فتكون `BL4/CL2 = 0x22` و `BL8/CL2 = 0x23`.
- قيمة التشغيل الافتراضية `BL4/CL2`. إذا طلبت الإعدادات قيمة مختلفة، فأول عملية وصول ترسل `MODE REGISTER SET` (حالة `MODE_SET`) قبل `ACTIVE`، ثم لا يُعاد إرساله في العمليات التالية. عند `Apply & reset` يعود الـ mode register لقيمة التشغيل.

### س7: لماذا `ACK` الكتابة في الدورة 6 والقراءة في الدورة 8 (BL4)؟

- الكتابة لها **write latency = 0**: أول beat على `D(7:0)` يظهر مع أمر `WRITE` نفسه في الدورة 3، ثم 4, 5, 6؛ فآخر beat (والـ `ACK`) في الدورة 6.
- القراءة تنتظر **CL = 2** بعد أمر `READ` في الدورة 3، فأول beat في الدورة 5 ثم 6, 7, 8؛ فآخر beat (والـ `ACK`) في الدورة 8.

### س8: متى يفوز الـ Refresh ومتى ينتظر؟ وهل يقاطع الـ burst؟

- الـ Refresh لا يقاطع أي burst أو access جارٍ؛ إن انتهى المؤقت أثناء انشغال المتحكم يبقى `pending = true`. عندما يعود الـ FSM إلى `IDLE`، إذا كان `refresh.pending` صحيحاً (والـ refresh مفعّل) يمنحه الـ Arbiter الأولوية حتى لو كان هناك طلب CPU منتظر (`cpu.pending`). الـ CPU ينتظر `tRFC = 9` دورات كحد أقصى افتراضياً. في المقابل، عند وصول الطلب أثناء refresh جارٍ، يبقى الطلب في `cpu.pending` ولا يبدأ إلا بعد انتهاء الـ refresh ثم `ACTIVE` في الدورة التالية لدورة `IDLE`.

### س9: كيف يعمل Refresh Counter؟

- يبدأ من 0. صف الـ refresh يُوضع على `A(11:0)` عبر الـ Row Address Mux أثناء `AUTO_REFRESH`. القيمة التالية `D = Q + 1` تُحسب بسلسلة ريبل: البت 0 بـ NOT، والبتات الأعلى بـ XOR مع الـ carry، والـ carry بـ AND. في **آخر دورة `REF_WAIT`** ترتفع نبضة الزيادة (`incrementPulse = 1`)، وعند الحافة الصاعدة التالية تلتقط الـ D flip-flops القيمة `D`، فيصبح `rowCounter = (rowCounter + 1) % rowCount` (يلف من 15 إلى 0). كل هذا معروض في بطاقة Refresh counter في الـ Gate Level ومغطى باختبارات.

### س10: ماذا يحدث بالضبط من الدورة 40 إلى 49 (بدون طلبات CPU)؟

- الدورة 40: المؤقت يصل 0 → `pending` → `AUTO_REFRESH` للصف 0 (`L L L H`، `A = row 0`)، ويُعاد تحميل المؤقت إلى 40.
- الدورات 41–48: `REF_WAIT` (`NOP`)؛ في الدورة 48 نبضة الزيادة مرتفعة.
- الدورة 49: `IDLE` مع `rowCounter = 1` و `refreshesCompleted = 1`.
- التكرار التالي يبدأ في الدورة **80** (row 1)، ثم 120، … أي كل 40 دورة. الـ sweep الكامل `16 × 40 = 640` دورة.

### س11: لماذا 2083 دورة وليس 2084 في حساب 64 ms / 4096 rows / 7.5 ns؟

- `64 ms / 4096 = 15.625 µs`، وبالقسمة على `7.5 ns` نحصل على `2083.33` دورة. التقريب للأسفل إلى **2083** يضمن أن الـ sweep كله (`2083 × 4096 × 7.5 ns ≈ 63.99 ms`) ينتهي **قبل** انتهاء الـ 64 ms. لو قُرِّب للأعلى لتجاوز الـ sweep نافذة الـ retention. والمحاكي يستخدم 40 دورة فقط لتبسيط العرض مع عرض الحساب الواقعي بجانبه.

### س12: من أين أتت أرقام Lecture Examples؟

- **Byte rate:** basic DRAM `1 B / 60 ns = 16.67 MB/s`؛ SDRAM BL4 `4 B / (8 × 7.5 ns) = 66.67 MB/s`؛ BL8 `8 B / (12 × 7.5 ns) = 88.89 MB/s`؛ صف كامل 2048 بايت `2048 B / ((2048 + 4) × 7.5 ns) = 133.07 MB/s`.
- **Bandwidth:** عند `7.5 ns` التردد `133.33 MHz`؛ SDRAM `133.33 × 4 B = 533 MB/s`، و DDR يضاعف `1066 MB/s`.
- **Refresh:** `128 ms / 4096 = 31.25 µs`، و `4096 × 60 ns = 245.76 µs`.

### س13: لماذا التلف عند 801 وليس 800؟

- العمر يبدأ من 0 ويزيد دورة كل مرة لا يُلمس فيها الصف. عند العمر 800 يكون قد مضى 800 دورة كاملة ضمن الحد المسموح (`retentionLimitCycles = 800`). أول دورة تتجاوز الحد هي 801، وعندها يصبح `age == limit + 1` فتتلف خلايا الصف. الاختبارات تتحقق من أن العمر 800 سليم و 801 تالف (وكذلك مع حد مخصص).

### س14: الـ Refresh لا يصلح الخلايا التالفة؟ ولماذا؟

- في هذا النموذج `corrupted` تعني أن البيانات فُقدت فعلاً بسبب تجاوز زمن الاحتفاظ؛ إعادة الشحن لا تُعيد القيمة المفقودة. لذلك تبقى العلامة ثابتة، والقراءة تُرجع القيمة القديمة مع تحذير. الكتابة إلى خلية (أو burst يكتب خلايا محددة) هي التي تعطي قيمة جديدة وتُزيل علامة التلف عن تلك الخلايا وحدها مع إعادة عمر الصف إلى 0.

### س15: لماذا قلت إن الكتابة تُصلح الخلايا التي يلمسها الـ burst فقط؟

- لأن الـ burst write يكتب نفس البايت إلى `BL` أعمدة متتالية؛ فمثلاً كتابة `0x5A` إلى `0x3A` في BL4 تُصلح الأعمدة 10–13 فقط (وتعيد عمر الصف كله إلى 0)، بينما تبقى بقية أعمدة الصف تالفة. هذا يوضح أن الـ burst يعمل على أعمدة متتالية وليس على خلية واحدة فقط، وأن الـ refresh لا يُصلح التلف.

### س16: كيف تضمن أن `step` لا يُفسد الحالة السابقة؟ وهل المحاكاة حتمية؟

- `step` يعمل على نسخ (clones) من المصفوفة والكائنات القابلة للتعديل، ثم يُرجع كائن `SimState` جديداً بالكامل. يوجد اختبار يجمّد الحالة بعمق (`deepFreeze`) ثم ينفذ `step` ويتأكد من عدم حدوث أي تعديل. ولا توجد عشوائية أو `Date.now()` داخل الـ core، لذلك نفس تسلسل المدخلات يعطي دائماً نفس النتائج (اختبار determinism).

### س17: كيف تعمل شاشة Gate Level المتصلة؟ وهل هي محاكاة منفصلة؟

- لا، ليست محاكاة منفصلة. `src/core/gates.ts` دوال نقية تأخذ `SimState` وتعيد خمس شبكات (netlists): Address Mux (بوابات AND لمصادر row/column/refresh/mode ثم OR)، Row Decoder (NOT + AND لكل word line مع enable)، Refresh Counter (NOT/XOR/AND + D flip-flops مع increment pulse)، Arbiter (NAND + NOT لطلب الـ refresh، وأولوية له، و READY/BUSY)، Command Encoder (state flags + op → بوابات OR ثم NOT للأطراف، و `CS_n` مربوط بـ 0).
- `src/core/circuit.ts` (`buildCircuitModel`) يحوّل هذه الشبكات إلى **دائرة واحدة متصلة**: 14 كتلة على أعمدة مراحل ثابتة، منافذ على الحواف (`edge` + `row`، مع استثناءات التغذية العكسية `stateBusy`)، و31 سلكاً معنوناً بقيم 0/1 الحية. `src/ui/circuitLayout.ts` يضع الكتل بـ **ELK** (`elkjs` محمّل عند الطلب فقط) ثم يوجّه الأسلاك عبر قنوات ثابتة: لافتات الوجهة عند حافة الكتلة التالية، أعمدة رأسية على يسار اللافتات، ممرات أفقية للأسلاك الطويلة، hop arcs عند التقاطع، وjunction dots عند التفرع. كل هذا حتمي ومخزّن مؤقتاً حسب `layoutKey`، ولا يُعاد مع كل دورة.
- الواجهة ترسم رموز البوابات الحقيقية وتكتب قيمة 0/1 على كل سلك (الأزرق = 1، الرمادي = 0)، مع جاكيت/لافتة رقيقة بلون المجموعة. `circuit.test.ts` (11 اختباراً) يتحقق من نموذج الدائرة، و`circuitLayout.test.ts` (5) يتحقق من التخطيط (لا تعارض لافتات/كتل/أسلاك، كل تقاطع له hop، وكل مسار متعامد)، و`gates.test.ts` (18) يتحقق من تطابق الشبكات مع المحرك في كل دورة.

### س18: ما الفرق بين `BUSY` و `ACTIVE` و `REFRESHING` و `REFRESH_PENDING`؟ وما علاقتها بـ `READY`؟

- `ACTIVE`: الـ FSM يخدم قراءة/كتابة (من `MODE_SET`/`ACTIVE` حتى `PRE_WAIT`).
- `REFRESHING`: الـ FSM ينفذ refresh (`AUTO_REFRESH` أو `REF_WAIT`).
- `REFRESH_PENDING`: المؤقت انتهى والـ refresh ينتظر `IDLE` (لن يبدأ أثناء burst).
- `BUSY`: كل ما سبق + وجود refresh معلّق + وجود طلب CPU في `cpu.pending` + أي حالة غير `IDLE`. و `READY = !BUSY`.

### س19: هل يؤثر `clockPeriodNs` على عمل الدائرة؟

- لا. المحاكاة تعمل بالدورات (cycles) فقط. `clockPeriodNs` يُستخدم في العرض والحسابات (تحويل الدورات إلى ns/µs/ms، الحساب الواقعي في Refresh & math، وحاسبات Lecture Examples). تغييره لا يغير عدد الدورات ولا الحالات. عند `7.5 ns` التردد `≈ 133.33 MHz`.

### س20: لماذا يجب أن يعود `REQ` إلى 0 بعد `ACK`؟

- يوجد علم `reqArmed` في `state.cpu`: يُلتقط الطلب عند `REQ = 1` ثم يصبح `reqArmed = false`. لا يعود `true` إلا عندما يُرى `REQ = 0` في دورة. لذلك بقاء `REQ` مرتفعاً بعد `ACK` لا يُنشئ طلباً ثانياً. واجهة الاستخدام تضيف أيضاً دورة `REQ = 0` إلزامية بعد `ACK` قبل عرض طلب جديد.

### س21: لماذا نعرض مصفوفة 16×16 فقط بينما الناقل معنون `A(11:0)`؟

- المحاضرة طلبت مصفوفة 16×16 للوضوح مع تسمية النواقل الحقيقية `A(11:0)` و `D(7:0)`. المحاكي يعرض 16×16 خلية افتراضية (rowBits = 4، colBits = 4 → عنوان منطقي 8 بت)، بينما ناقل العنوان في الرسومات يحمل التسمية `A(11:0)` والقيم المنطقية تُمدَّد بالأصفار حتى 12 بت (وأعلى 7 بتات تبقى صفراً في عرض الـ Gate Level). يمكن توسيع الهندسة في الإعدادات حتى 32×32=`2^5 × 2^5` (10 بت عنوان منطقي) ولا تزال ضمن 12 بت.

### س22: كيف تغيّر أبعاد المصفوفة أو طول الـ burst؟

- من تبويب `Settings`: `rowBits` و `colBits` بين 2 و 5 → `rowCount = 2^rowBits` و `colCount = 2^colBits` وعرض العنوان = `rowBits + colBits`. و `Burst length` إما 4 أو 8. عند اختيار BL8 يصبح `tRC = max(tRAS + tRP, tRCD + CL + 8) = 12` دورة بالإعداد الافتراضي، وأول عملية وصول ترسل `MODE REGISTER SET` (`0x23`) قبل `ACTIVE`، بينما العمليات التالية لا تعيده. و `CAS latency` من 1 إلى 4.

### س23: ماذا لو كان الـ sweep أطول من الـ retention؟

- الـ sweep = `refreshIntervalCycles × rowCount`؛ يجب أن يبقى أقل من نافذة الـ retention وإلا لن يصل الـ refresh إلى كل صف في وقته وستتلف بعض الصفوف رغم أن الـ refresh مفعّل. لوحة Refresh & math و Settings تعرضان تحذيراً أحمر عندما يتجاوز الـ sweep الحد. بالإعداد الافتراضي `16 × 40 = 640 ≤ 801` فلا مشكلة.

### س24: ما الفرق بين Interleaved memory و DDR و RDRAM؟

- **Interleaved memory:** توزيع العناوين المتتالية على banks مختلفة بحيث يتداخل الوصول لبنك مع حساب/فتح بنك آخر → إخفاء زمن الوصول دون تسريع المصفوفة نفسها.
- **DDR SDRAM:** نفس بنية أوامر الـ SDRAM تقريباً لكن البيانات تُنقل على حافتي الساعة (نقلان لكل دورة) → مضاعفة الـ bandwidth (533 → 1066 MB/s في المثال) مع تعقيد إشارات أعلى.
- **RDRAM (Rambus):** ناقل حزمي ضيق وعالي التردد مع بروتوكول request/response؛ pin bandwidth عالٍ لكن latency مرتفعة وتكلفة وملكية مغلقة، ولذلك خسر أمام DDR التجاري.

---

## 13. التشغيل والاختبارات

```bash
npm install        # تثبيت الحزم
npm run dev        # تشغيل الواجهة (Vite) على http://localhost:5173
npm test           # تشغيل 79 اختباراً (Vitest)
npm run build      # فحص TypeScript + بناء الإنتاج في dist/
npm run preview    # معاينة نسخة الإنتاج
```

ملفات الاختبارات (8 ملفات على الـ core النقي + ملف تخطيط الدائرة — 9 ملفات، 79 اختباراً):

| الملف | عدد الاختبارات | ماذا تغطي؟ |
| --- | --- | --- |
| `src/core/address.test.ts` | 10 | تقسيم العنوان، أشكال مختلفة، masking، التنسيق، الوصول بهندسة مختلفة، تعدد row/column/burst column على `A(11:0)`، صحة الإعداد الافتراضي، اشتقاق التوقيتات الافتراضية، القيم غير الصالحة، `tRAS ≥ tRCD + 1`. |
| `src/core/commands.test.ts` | 4 | جدول الأوامر يطابق المحاضرة بالضبط (بما فيه `NOP = L H H H`)، نصوص المستويات، encode/decode لكل الأوامر، `null` للتركيبات غير المعرّفة. |
| `src/core/timing.test.ts` | 8 | موجة الكتابة BL4 الافتراضية (`ACTIVE c1, WRITE c3, beats c3–c6, ACK c6, IDLE c9`)؛ موجة القراءة BL4 (`beats c5–c8, ACK c8, PRECHARGE c7` يتداخل مع البيانات)؛ القيم المشتقة (`tRCD=2, CL=2, tRAS=6, tRP=2, tRC=8, tRFC=9`) وكلمات الـ mode `0x22`/`0x23`؛ أول وصول BL8 يرسل `MODE REGISTER SET` (`0x23`) قبل `ACTIVE` ثم قراءة beats c6–c13 / ACK c13 / PRECHARGE c12؛ عدم تكرار MRS بعد التحميل؛ تغيير `tRCD/CL/tRP/tRFC`؛ رفض التوقيتات وأطوال الـ burst غير الصالحة؛ استقلال توقيت بيانات القراءة عن توقيت الكتابة. |
| `src/core/refresh.test.ts` | 10 | `AUTO REFRESH` كل 40 دورة خاملة؛ `AUTO_REFRESH c40, REF_WAIT c41–c48, IDLE c49`؛ زيادة الـ row counter ودورانه؛ بقاء كل الخلايا سليمة 900 دورة مع الـ refresh؛ أولوية الـ refresh المعلّق على طلب CPU في `IDLE`؛ عدم مقاطعة الـ refresh للـ burst؛ مسار P3 (AUTO REFRESH c1، انتظار القراءة، ACK c18)؛ إلغاء refresh معلّق عند التعطيل أثناء access؛ استخدام `tRFC`؛ توقيت P1 (ACK c6) و P2 (بيانات c5–c8 و ACK c8). |
| `src/core/retention.test.ts` | 7 | سليم عند 800 وتالف عند 801 مع تعطيل الـ refresh؛ تحذير تعطيل الـ refresh وإيقاف المؤقت؛ الإبلاغ عن قراءة تالفة وعدم إصلاحها؛ ثبات التلف بعد الـ refresh؛ كتابة burst تُصلح فقط الخلايا التي تلمسها؛ حماية الصف النشط وبقاء الصفوف غير الملموسة تتلف؛ حد retention مخصص يتلف عند `limit + 1` بالضبط. |
| `src/core/engine.test.ts` | 6 | عدم تعديل الحالة المُدخلة (frozen state)، الحتمية (determinism)، حدود الـ trace والـ log، ثوابت الحالة (`READY/BUSY/ACTIVE/REFRESHING`)، دوال الـ selectors (`getSelectedCell` للطلب المنتظر والنشط، والكتل والمسار المضوء). |
| `src/core/gates.test.ts` | 18 | بدائيات البوابات (NOT/AND/OR/XOR/NAND/NOR وكل قيمة مشتقة 0 أو 1)؛ Address Mux (حدود AND-OR واختيار row/column/mode/refresh)؛ Row Decoder (المتممات و word lines one-hot مع enable)؛ Refresh Counter (`D = Q + 1` بسلسلة carry، نبضة الزيادة فقط في آخر `REF_WAIT`، والدوران)؛ Arbiter (منح one-hot، أولوية refresh، READY/BUSY)؛ Command Encoder (تطابق الأطراف مع المحرك في كل دورة، وكل أمر one-hot، و `CS_n` منخفض مع NOP)؛ `deriveGateNets` كحزمة واحدة. |
| `src/core/circuit.test.ts` | 11 | نموذج الدائرة الواحدة: 14 كتلة على مراحل ثابتة، 31 سلكاً معنوناً بأطراف مصدر/هدف حقيقية، الأطراف الخارجية على اليسار/اليمين فقط، منافذ التغذية العكسية على الحافة المقابلة (`fsm.stateBusy` يساراً و`arbiter.stateBusy` يميناً)، صف واحد لكل منفذ على الحافة، junction dots للمروحيات، تطابق قيم الأسلاك الحية مع شبكات البوابات، ترميزات الحالة/العملية، توسيع الكتل العريضة والهندسات البديلة. |
| `src/ui/circuitLayout.test.ts` | 5 | رسم ELK بمنافذ مثبتة على الحافة الصحيحة؛ أعمدة مراحل من اليسار لليمين؛ كل سلك يبدأ/ينتهي على منفذه بدقة ومتعامد؛ لا سلك يخترق كتلة؛ لافتة واحدة لكل سلك على سلكها ولا تتعارض مع كتلة أو لافتة أو سلك آخر؛ hop arc عند كل تقاطع؛ junction dot على تفرعات المروحيات؛ تخزين التخطيط حسب المفتاح البنيوي؛ نظافة التخطيط عند توسيع mux/decoder؛ بقاء نص 16 px ≥ 12.3 px عند Fit على 1366×768؛ قياس عرض النص واللافتات. |

---

## 14. ملخص سريع للأرقام الافتراضية (للحفظ قبل المناقشة)

| البند | القيمة |
| --- | --- |
| المصفوفة | 16 row × 16 col × 8 bit (256 خلية) |
| النواقل | العنوان `A(11:0)` (المنطقي 8 بت: `A[7:4]` row، `A[3:0]` col)، البيانات `D(7:0)` |
| زمن الدورة `tCLK` | 7.5 ns (≈ 133.33 MHz) |
| `tRCD / CL / tRAS / tRP / tRFC` | 2 / 2 / 6 / 2 / 9 دورات |
| `tRC` | 8 دورات (BL4) / 12 دورة (BL8) |
| الأوامر | `NOP LHHH` · `ACTIVE LLHH` · `READ LHLH` · `WRITE LHLL` · `PRECHARGE LLHL` · `AUTO REFRESH LLLH` · `MRS LLLL` |
| Mode register | تشغيل `BL4/CL2` = `0x22`؛ `BL8/CL2` = `0x23`؛ يرسل MRS قبل أول access عند الاختلاف فقط |
| كتابة BL4 | `ACTIVE c1` → `WRITE c3` → beats c3–6 → `ACK c6` → `PRECHARGE c7` → `IDLE c9` |
| قراءة BL4 | `ACTIVE c1` → `READ c3` → beats c5–8 → `ACK c8` → `PRECHARGE c7` → `IDLE c9` |
| قراءة BL8 (أول وصول) | `MRS c1` → `ACTIVE c2` → `READ c4` → beats c6–13 → `ACK c13` → `PRECHARGE c12` → `IDLE c14` |
| كتابة BL8 (أول وصول) | `MRS c1` → `ACTIVE c2` → `WRITE c4` → beats c4–11 → `ACK c11` → `PRECHARGE c12` → `IDLE c14` |
| الـ Refresh | `AUTO_REFRESH c40` → `REF_WAIT c41–48` → `IDLE c49` → التالي c80 (كل 40 دورة) |
| مدة الـ Refresh | 9 دورات (`tRFC`)؛ السلسلة الكاملة (sweep) = `16 × 40 = 640` دورة |
| حد الاحتفاظ (retention) | 800 دورة → التلف عند **801**؛ أقصى عمر مع الـ refresh = 631 دورة |
| السيناريوهات | P1 يتوقف عند #6 · P2 عند #8 · P3 عند #18 · P4 عند #801 (256 خلية تالفة) |
| الحساب الواقعي | `64 ms / 4096 = 15.625 µs` → `2083.33` → **2083 دورة** → sweep ≈ 63.99 ms |
| Lecture Examples | 16.67 / 66.67 / 88.89 / 133.07 MB/s · 533 / 1066 MB/s · 31.25 µs و 245.76 µs |
| الاختبارات | 79 اختباراً في 9 ملفات (آخر تشغيل: كلها ناجحة) |
