# Railway API 数据库迁移

在 Railway 的 `production` 环境打开 `aid-api` 的 **Settings → Deploy → Pre-deploy Command**，填入 `/app/aid-db-migrate`。将包含迁移命令的代码推送到部署分支后，在 Railway 应用暂存配置。Railway 在构建新镜像后、启动新版 API 前执行该命令。迁移完成时日志会打印 `Database migrations complete`。迁移失败时，Railway 会停止这次部署，部署日志会显示出错的 SQL 文件和错误。

迁移复用 API 的 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USERNAME` 和 `DB_PASSWORD`。数据库账号需要有待执行脚本所用的 DDL 和数据修改权限，以及读写 `aid_schema_history` 的权限。

迁移默认以生产库的 `3.0.3` 为基线。首次运行从 `sql/v3.0.4.sql` 开始。该脚本中的建表语句可重复执行，首次自动迁移会把它记入 `aid_schema_history`。其他环境可用 `AID_SQL_BASELINE_VERSION` 指定该库已具备的初始化版本。

后续迁移放在 `sql/v<版本>.sql`，按版本顺序执行。成功的脚本按文件名跳过。MySQL 的 DDL 可以在脚本执行完前提交，因此脚本应能在部分执行后重试，并与部署窗口内仍在运行的旧版 API 兼容。
