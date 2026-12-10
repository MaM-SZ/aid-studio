# 用 TokenMKT 接入 yux8 图片和视频

`yux8-media@1.4.1` 支持 9 个异步生图模型、Seedance 2.0 按次快速版、3 个按 Token 结算及 4 个按秒结算的 Seedance 模型，以及按秒计费的 MiniMax H3、MiniMax H3 Max、Kling V4 Flash、Kling V4 Video 和 MAGI 2。适用于 New API `v1.0.0-rc.51` 的任务插件后台。

## TokenMKT

1. 在现有 `yux8-media` 插件上传同目录的 `plugin.js`，确认插件版本 `1.4.1`。
2. 任务插件渠道使用 `yux8-media`，上游 API 地址填 `https://api.lk888.ai`，上游 Key 须授权该模型对应的线路。按次模型使用 `seedance-2.0-anci`。按 Token 模型使用下表的调用标识。
3. TokenMKT 生图按 `image_count` 计费。Nano Banana、Seedream 和可灵可用 `resolution` 匹配分辨率。Seedream、可灵另提供 `input_image_count`，由对应线路的费率决定每张参考图单价及免费张数。万相 2.7 使用 `quality` 区分 `standard` 和 `pro`。提交时用实际发给上游的参数计算上述字段，任务成功后沿用提交用量。按次视频按 `video_count = 1` 收取已配置的 USD 单价。按 Token 视频在「Yux8 Media」插件定价中填写各档的 USD/百万 Token 单价，按约定以 yux8 对应档位成本 ÷ 0.70 设置售价。

| 操作 | TokenMKT | yux8 |
|---|---|---|
| 提交图片 | `POST /yux8-media/images` | `POST /v1/media/generate` |
| 查询图片 | `GET /yux8-media/images/{task_id}` | `GET /v1/media/status?task_id={yux8任务ID}` |
| 提交按次视频 | `POST /yux8-media/videos` | `POST /v1/media/generate` |
| 查询按次视频 | `GET /yux8-media/videos/{task_id}` | `GET /v1/media/status?task_id={yux8任务ID}` |
| 提交按 Token 视频 | `POST /yux8-media/videos` | `POST /api/v3/contents/generations/tasks` |
| 查询按 Token 视频 | `GET /yux8-media/videos/{task_id}` | `GET /api/v3/contents/generations/tasks/{id}` |
| 提交按秒满血版 | `POST /yux8-media/videos` | `POST /api/v3/anmiao/contents/generations/tasks` |
| 查询按秒满血版 | `GET /yux8-media/videos/{task_id}` | `GET /api/v3/anmiao/contents/generations/tasks/{id}` |
| 提交按秒全能参考 | `POST /yux8-media/videos` | `POST /v1/media/generate` |
| 查询按秒全能参考 | `GET /yux8-media/videos/{task_id}` | `GET /v1/media/status?task_id={yux8任务ID}` |
| DreamBuilder Seedance 提交 | `POST /yux8-media/ark/videos` | `POST /api/v3/contents/generations/tasks` |
| DreamBuilder Seedance 查询 | `GET /yux8-media/ark/videos/{task_id}` | `GET /api/v3/contents/generations/tasks/{id}` |

| TokenMKT 调用标识 | 上游模型标识 | 支持的分辨率 |
|---|---|---|
| `seedance-2.0-guanfang` | `doubao-seedance-2-0-260128` | 480p、720p、1080p、4K |
| `seedance-2.5-guanfang` | `doubao-seedance-2-5-260628` | 480p、720p、1080p |
| `seedance-2.5-flash` | `doubao-seedance-2-5-flash-261115` | 480p、720p |

按 Token 模型的计费字段为 `tokens`、`resolution` 及 `video_input`。`video_input` 取 `none` 或 `video`，可与分辨率组合配置单价。提交时按输出时长和分辨率预估用量，自动时长 `-1` 按模型时长上限预估。参考视频的用量随上游实际计费返回。轮询确认成片及有效的 `usage.completion_tokens` 后，以该字段的实际 Token 数结算。按秒模型使用 `seconds` 和 `resolution` 定价，秒数取创建请求的固定时长。参考视频可能产生线路附加费，当前按秒入口拒绝参考视频。

| 按秒模型 | 版本 | 分辨率 |
|---|---|---|
| `seedance-2.0-guanfang-anmiao` | 标准 | 480p、720p、1080p、4K |
| `seedance-2.5-guanfang-anmiao` | 标准 | 480p、720p、1080p |
| `seedance-2.0-anmiao-quannengcankao` | Mini | 480p、720p |
| `seedance-2.5-anmiao-quannengcankao` | 标准 | 480p、720p、1080p |

DreamBuilder 保存 TokenMKT 返回的 `task_id` 并轮询对应的查询入口。TokenMKT 的插件驱动用 yux8 任务 ID 查询上游并返回状态。完成时响应包含 `status: "completed"` 和 `url`。

## 五款按秒视频的固定线路

2026 年 12 月 9 日上线。TokenMKT 渠道 `yux8-视频-固定线路` 使用专用密钥，每款模型固定一条线路。TokenMKT 的 **Yux8 Media** 定价按 yux8 成本 ÷ 0.70 向上保留六位。DreamBuilder 复用 **TokenMKT** 供应商和视频令牌，秒价按 1:1 向上保留两位。两端提交与轮询沿用 `/yux8-media/videos`。

| TokenMKT 模型标识 | 线路 | 分辨率 | yux8 成本/秒 | TokenMKT 售价/秒 | DreamBuilder 积分/秒 |
|---|---|---|---:|---:|---:|
| `yux8-minimax-h3` | ST | 768P | 0.1639 | 0.234143 | 0.24 |
| `yux8-minimax-h3` | ST | 1080P | 0.3278 | 0.468286 | 0.47 |
| `yux8-minimax-h3` | ST | 2K | 0.5122 | 0.731715 | 0.74 |
| `yux8-minimax-h3` | ST | 4K | 0.6146 | 0.878000 | 0.88 |
| `yux8-minimax-h3-max` | 官方直连 | 480P | 0.6148 | 0.878286 | 0.88 |
| `yux8-minimax-h3-max` | 官方直连 | 768P | 0.9315 | 1.330715 | 1.34 |
| `yux8-kling-v4-flash` | KL-CN | 720P | 0.8384 | 1.197715 | 1.20 |
| `yux8-kling-v4-video` | KL-CN | 720P | 1.3973 | 1.996143 | 2.00 |
| `yux8-kling-v4-video` | KL-CN | 1080P | 2.0960 | 2.994286 | 3.00 |
| `yux8-magi-2` | DMC-default | 1080P | 0.9781 | 1.397286 | 1.40 |

MAGI 2 的 DMC-default 线路仅开放文生视频，提交固定使用 `mode=cankaosheng`。H3 的多图参考最多 5 张，避免超出当前线路的参考图价格范围。H3 Max 的首帧及首尾帧随输入图片比例生成。五款模型均已通过 TokenMKT 文生视频出片验收。

## TokenMKT 视频售价

2026 年 12 月 7 日复核 yux8 模型广场线路报价和 TokenMKT 的 Yux8 Media 插件定价。售价按页面的成本数值除以 0.70，向上取整至表中精度，单位为 USD。存在两档时按「不含参考视频 / 含参考视频」排列。按次版已通过 TokenMKT 到 yux8 的出片与扣费验收，其余七个模型待通过固定线路出片对账。

| 模型 | yux8 线路 | 计价单位 | 分辨率 | yux8 成本 | TokenMKT 售价 |
|---|---|---|---|---|---|
| `seedance-2.0-anci` | PG-video · 快速 | 每条 | 720p | 6.5205 | 9.32 |
| `seedance-2.0-guanfang` | 官方特惠 · 标准 | 每百万 Token | 480p / 720p | 36.8874 / 21.7971 | 52.6963 / 31.1388 |
| `seedance-2.0-guanfang` | 官方特惠 · 标准 | 每百万 Token | 1080p | 41.3188 / 25.3895 | 59.0269 / 36.2708 |
| `seedance-2.0-guanfang` | 官方特惠 · 标准 | 每百万 Token | 4K | 21.1005 / 13.0528 | 30.1436 / 18.6469 |
| `seedance-2.5-guanfang` | 官方特惠 | 每百万 Token | 480p / 720p | 56.3371 / 33.8134 | 80.4816 / 48.3049 |
| `seedance-2.5-guanfang` | 官方特惠 | 每百万 Token | 1080p | 58.0561 / 34.6787 | 82.9373 / 49.5410 |
| `seedance-2.5-flash` | TR-SD | 每百万 Token | 480p / 720p | 59.3887 / 36.1497 | 84.8410 / 51.6425 |
| `seedance-2.0-guanfang-anmiao` | 官方特惠 · 标准 | 每秒 | 480p | 0.3968 | 0.5669 |
| `seedance-2.0-guanfang-anmiao` | 官方特惠 · 标准 | 每秒 | 720p | 0.8383 | 1.1976 |
| `seedance-2.0-guanfang-anmiao` | 官方特惠 · 标准 | 每秒 | 1080p | 2.2579 | 3.2256 |
| `seedance-2.0-guanfang-anmiao` | 官方特惠 · 标准 | 每秒 | 4K | 4.6164 | 6.5949 |
| `seedance-2.5-guanfang-anmiao` | MC-S | 每秒 | 480p | 0.8384 | 1.1978 |
| `seedance-2.5-guanfang-anmiao` | MC-S | 每秒 | 720p | 1.2110 | 1.7300 |
| `seedance-2.5-guanfang-anmiao` | MC-S | 每秒 | 1080p | 2.4221 | 3.4602 |
| `seedance-2.0-anmiao-quannengcankao` | 官方特惠 · Mini | 每秒 | 480p | 0.2012 | 0.2875 |
| `seedance-2.0-anmiao-quannengcankao` | 官方特惠 · Mini | 每秒 | 720p | 0.4284 | 0.6120 |
| `seedance-2.5-anmiao-quannengcankao` | MC-S | 每秒 | 480p | 0.8384 | 1.1978 |
| `seedance-2.5-anmiao-quannengcankao` | MC-S | 每秒 | 720p | 1.2110 | 1.7300 |
| `seedance-2.5-anmiao-quannengcankao` | MC-S | 每秒 | 1080p | 2.4221 | 3.4602 |

验收时先用最低分辨率和固定短时长。按次版沿用已验收的 720p、5 秒。通过 TokenMKT 与 yux8 两侧日志核对同一任务的计价单位、结算量、账单和结果。

## yux8 图片计费核对（2026 年 12 月 8 日）

调价前，TokenMKT `优惠生图分组` 使用 Yux8 Media `1.2.0`，已与 yux8 使用日志对上的图片任务在 TokenMKT 按 `image_count` 收取 `$0.20/张`。yux8 使用闪电额度扣费，在线充值基础档显示 ¥5 到账 5 个额度。下表以 yux8 原始额度列示，参考图费用按线路计算。

| 模型 | yux8 历史实扣 | 上游价目表 |
|---|---:|---|
| Nano Banana 2 | 0.1304 | BR-banana2-VVVIP 的 0.5K、1K、2K、4K 同价 |
| Nano Banana 2.1 | 0.0978、0.1435 | XT-flow 的 1K、2K、4K 同价。TA-默认分组分档收费 |
| Nano Banana Pro | 0.1025 | XT-prob 的 1K、2K、4K 均为 0.1025，XT-flow 三档均为 0.1565（12 月 9 日价目） |
| Seedream 5.5 | 0.1492（AR 线路 1K） | AR 线路 1K、1.5K 各 0.1492，2K 0.264，参考图 0.0574/张 |
| Seedream 5.0 Pro | 0.3353 | wk火山官方直连的 1K 0.3353、2K 0.652，首张参考图免费，其余 0.0373/张 |
| Kling Image V4 | 0.6334（TX-xy 线路 2K） | TX-xy 线路 2K 0.6334、4K 0.9501、8K 1.5835，参考图 0.0317/张 |
| Midjourney | 0.5216 | 同一历史异步任务在 TokenMKT 实扣 $0.20，优先以渠道日志核对结算 |
| Wan 2.6 Image | 0.1304 | 历史样本实扣 |
| Wan 2.7 Image | 0.1863 | 官方直连标准画质 0.1863、高质量 0.4658 |

已检查的 Seedream 5.5 与 Kling 任务使用价格优先策略。30% 毛利以表中的成本基准计算，实际毛利随命中的线路成本变化。Nano Banana 2.1 使用历史较高实扣 0.1435，Nano Banana Pro 使用历史实扣 0.1025，对应同价线路的三个分辨率。

## DreamBuilder 生图

在「配置中心 → 模型与计费 → 模型管理」使用现有 `TokenMKT` 供应商。API 地址为 `https://ai.tokenmkt.cc`，调用凭证为有对应渠道分组权限的 TokenMKT API Key，认证使用 `Authorization: Bearer`。

新增生图模型时填写唯一的平台模型编码，真实模型标识使用下表里的值。「能力、调用与计费 → 调用协议」的默认绑定填以下字段。

| 字段 | 值 |
|---|---|
| 协议 | `configurable-async-image` |
| 模型调用标识 | 对应的 yux8 模型 ID |
| 提交接口路径 | `/yux8-media/images` |
| 查询接口路径 | 留空，现有客户端会在提交路径后拼接 `/{task_id}` |
| 单次最大出图数量 | `1` |

在「参数表单」添加 `size`（输出规格），填写允许的档位和默认值。同时在「能力开关与规格 → 场景规则」启用所需规格和比例。「调用协议 → 固定参数」中的 `size` 应留空，避免覆盖请求中的尺寸。

### 图片上线价格（2026 年 12 月 9 日）

TokenMKT 已激活 Yux8 Media `1.3.0`。TokenMKT 按 1:1 取 yux8 成本数值，除以 0.70 后向上取到两位小数。DreamBuilder 文生图、图生图使用等额积分价格，保留两位小数。

| 模型 ID | TokenMKT USD/张、DreamBuilder 积分/张 | 参考图附加费 |
|---|---|---|
| `banana-2` | 各已配置档位 0.19 | — |
| `banana-2.1` | 各已配置档位 0.21 | — |
| `banana-pro` | 1K、2K、4K 各 0.15 | — |
| `mj_imagine` | 0.75 | — |
| `doubao-seedream-5-5-261028` | 1K、1.5K 各 0.22，2K 0.38 | 0.09/张 |
| `doubao-seedream-5-0-pro-260628` | 1K 0.48，2K 0.94 | 首张免费，其余 0.06/张 |
| `kling-image-v4` | 2K 0.91，4K 1.36，8K 2.27 | 0.05/张 |
| `wan2.6-image` | 0.19 | — |
| `wan2.7-image` | 标准 0.27。TokenMKT 高画质 0.67，DreamBuilder 当前开放标准画质 | — |

可灵默认使用 2K。DreamBuilder 后台已回读 Seedream 5.5 文生图和图生图的 1.5K 选项及图生图 SKU，当前图生图上限为一张参考图。后台试算可检查预估积分，前台 1.5K 参数传递及调价后的三端实扣待对账。

## DreamBuilder 视频

视频模型归属现有 `TokenMKT` 供应商，API 地址使用 `https://ai.tokenmkt.cc`。为视频模型配置有对应渠道分组和模型权限的 TokenMKT 凭证。DreamBuilder 的「New API 站点」供应商常规模型新增入口只提供文本和图片，生产配置需在验证视频协议、能力、业务绑定及凭证可用后使用配置迁移写入。

| 档位 | DreamBuilder 协议 | 提交路径 | 查询路径 |
|---|---|---|---|
| 按次及按秒 | `configurable-async-video` | `/yux8-media/videos` | `/yux8-media/videos/{task_id}` |
| 按 Token | `seedance-video` | `/yux8-media/ark/videos` | `/yux8-media/ark/videos/{task_id}` |

DreamBuilder 的用户报价使用 `chargeType: "VIDEO"` 和 `meterType: "PER_SECOND"`。系统预扣按所选秒数乘 SKU 秒价，再乘模型倍率和全局倍率。2026 年 12 月 7 日生产环境查询到全局倍率为 `1`。下列秒价使用 TokenMKT 的实际扣费作为成本，配置积分前需确认 USD 与积分的计价口径。

| TokenMKT 计费 | DreamBuilder 秒价 |
|---|---|
| 按秒 | 取对应分辨率的 TokenMKT 秒价。结算按提交时长计费需在上线验收中核对。 |
| 按次 | 按每个允许的时长设置等效秒价。`seedance-2.0-anci` 的 720p 档支持 5 至 15 秒，秒价为 `9.32 ÷ 所选秒数` USD/秒。 |
| 按 Token | 以分辨率、画幅及参考输入条件对应的实测用量计算 `Token/秒 × TokenMKT 单价 ÷ 1,000,000`。提交时的秒价是估算值，完整覆盖实际成本须按终态用量对账。 |

按 Token 模型的真实模型码使用表中的 **TokenMKT 调用标识**。Ark 兼容入口接受 `content` 数组，并在终态返回 `status: "succeeded"`、`content.video_url` 及 `usage.completion_tokens`。TokenMKT 按终态 Token 用量结算。

正式启用前核对 yux8 凭证的渠道策略。在使用按 Token 结算的模型上验证实际线路返回 `usage.completion_tokens`，并按对应线路的分辨率、有无参考视频档核价。同一模型在 yux8 的不同线路可能采用不同的计量单位。

## 验证

```sh
new-api plugin lint plugin.js
new-api plugin test plugin.js --fixture fixtures.json
node verify.mjs
```

本地用例覆盖提交和查询、按次及按秒计费、Token 预估及结算。通过 TokenMKT 实测时，核对终态、结果 URL、用量日志中的实际 Token 数与 yux8 账单。

[yux8 API 文档](https://yux8.com/apidoc) · [New API v1.0.0-rc.51 任务插件契约](https://github.com/QuantumNous/new-api/blob/v1.0.0-rc.51/docs/plugin-api/v1.md)
