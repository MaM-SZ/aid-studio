# Railway API 数据库迁移

在 Railway 的 `production` 环境打开 `aid-api` 的 **Settings → Deploy → Pre-deploy Command**，填入 `/app/aid-db-migrate`。将包含迁移命令的代码推送到部署分支后，在 Railway 应用暂存配置。Railway 在构建新镜像后、启动新版 API 前执行该命令。迁移完成时日志会打印 `Database migrations complete`。迁移失败时，Railway 会停止这次部署，部署日志会显示出错的 SQL 文件和错误。

迁移复用 API 的 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USERNAME` 和 `DB_PASSWORD`。数据库账号需要有待执行脚本所用的 DDL 和数据修改权限，以及读写 `aid_schema_history` 的权限。

迁移默认以生产库的 `3.0.3` 为基线。首次运行从 `sql/v3.0.4.sql` 开始。该脚本中的建表语句可重复执行，首次自动迁移会把它记入 `aid_schema_history`。其他环境可用 `AID_SQL_BASELINE_VERSION` 指定该库已具备的初始化版本。

后续迁移放在 `sql/v<版本>.sql`，按版本顺序执行。成功的脚本按文件名跳过。MySQL 的 DDL 可以在脚本执行完前提交，因此脚本应能在部分执行后重试，并与部署窗口内仍在运行的旧版 API 兼容。

## Waffo Pancake 充值

在店铺 `STO_5cUeUQpnJ0LHsc8LmUrgpJ` 中准备已发布的一次性积分充值商品，配置人民币（CNY）价格。应用创建收银台时使用本站套餐的实付金额。订单列表和统计使用 `waffo` 渠道码。

在 `aid-api` 的 Variables 中填写生产配置。

| 变量 | 值 |
| --- | --- |
| `WAFFO_MERCHANT_ID` | Waffo API 与开发页面的 Merchant ID |
| `WAFFO_PRODUCT_ID` | 该店铺在售的「平台积分充值」商品 `PROD_3V5miMPZVeQnOTlulATLqp` |
| `WAFFO_PRIVATE_KEY` | Waffo 生产 API 私钥 PEM，保存在 Railway 私密变量中 |
| `WAFFO_WEBHOOK_PUBLIC_KEY` | Waffo 生产 Webhook 验签公钥 PEM |
| `WAFFO_MODE` | `prod` |
| `WAFFO_ENABLED` | 所需配置齐全后设为 `true` |
| `WAFFO_SUCCESS_URL` | 可选，支付完成页的返回链接，使用本站绝对 HTTPS URL |

在 Waffo 店铺新增一个生产 Webhook，订阅 `order.completed`，收件地址填写站点公网域名下的 `/aid/pay/notify/waffo`。本站用 `aid-recharge-` 前缀识别充值订单。部署前后端后，在充值弹窗选择 Waffo，打开收银台并核对本站订单和到账积分。已打开的收银台链接可能在本站取消订单后继续有效，直到链接到期。收到有效的付款通知后，本站仍会为对应订单入账。Waffo 退款从 Waffo 后台处理，运营需同步核对本站积分。
