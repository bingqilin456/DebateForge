# 2 核 2GB 公网轻量化部署指南

一句话版本：一台 2 核 2GB 的小服务器上，只跑三个容器——**Caddy（HTTPS 边缘）+ Go 应用 + 调优过的 MySQL 8.4**；镜像在 GitHub Actions 上编译好再拉下来，本机不编译、不常驻备份进程。

生产唯一入口是 [compose.prod.yaml](compose.prod.yaml)。`compose.yaml`、`compose.trial*.yaml`、`compose.byok.yaml`、`ops/backup`、`ops/health`、`infra/demo` 等历史演练目录仅作兼容归档，别在正式环境使用它们。

## 1. 拓扑与内存预算

```
公网 80/443/udp443
        │
   ┌────▼─────┐   专用内网 proxy（172.30.70.0/28，edge 固定 172.30.70.2）
   │  edge    │   Caddy 2，自动申请/续期 Let's Encrypt 证书
   │  Caddy   │   静态 SPA + /api 反向代理（SSE 不缓冲）
   └────┬─────┘
        │  app:8080
   ┌────▼─────┐   database 网络（internal，无出网）
   │  app     │   Go 服务，AI_MODE=byok，出网只走 byok-egress
   └────┬─────┘
   ┌────▼─────┐
   │  mysql   │   MySQL 8.4.13 + mysql/my-2c2g.cnf
   └──────────┘
```

常驻只有 3 个容器；`migrate` 是 `profiles: [migration]` 的一次性容器，跑完即退出。

| 容器 | 内存上限 | 典型常驻 | 说明 |
| --- | --- | --- | --- |
| edge | 96 MB | 25–40 MB | Caddy 静态 + 反代，证书存 `caddy-data` 卷 |
| app | 320 MB | 50–110 MB | `GOMEMLIMIT=240MiB`、`GOGC=75` |
| mysql | 768 MB | 450–600 MB | buffer pool 256 MB，关闭 binlog 与 performance_schema |
| 合计 | 1184 MB 上限 | 约 620–800 MB（含系统） | 2GB 机器余量足够，另有 2GB Swap 兜底 |

关键取舍：

- **关闭 binlog**：2C2G 的 40GB 小盘经不起持续 binlog 写入，改用每日逻辑加密备份。确实需要时间点恢复（PITR）时，改成 `binlog_expire_logs_seconds=259200` + `max_binlog_size=64M` 并重新评估磁盘。
- **固定可信代理**：`edge` 在 `proxy` 网络的 IPv4 固定为 `172.30.70.2`，与 `backend/internal/platform/config.go` 的 `TrustedProxy` 完全一致。Caddy 只重写单一 `X-Real-IP`，并清空客户端自带的 `X-Forwarded-For` / `Forwarded`。
- **BYOK 默认开启**：用户模型 Key 只在服务端加密保存，主密钥来自 Docker secret；浏览器不保存 Key，也不直连供应商。

## 2. 首次上线

### 2.1 初始化宿主机

要求：Debian/Ubuntu、Docker Engine 28+、Compose v2、域名 A/AAAA 记录已指向本机公网 IP（Let's Encrypt 需要 80 端口可达）。

```bash
git clone <仓库地址> /opt/siyige && cd /opt/siyige
sudo bash deploy/scripts/init-host-2c2g.sh
```

脚本会（可重复执行，不覆盖已有文件）：

1. 创建 2GB Swap 并写入 `/etc/fstab`，设置 `vm.swappiness=10`；
2. 生成 `/etc/siyige/secrets/` 下 4 个 64 位十六进制密钥：`root.txt`、`app.txt`、`migrator.txt`、`byok_master_key.txt`（目录 0700、文件 0600）；
3. 打印只放行 22/80/443 的 UFW 建议命令（不自动改防火墙）。

注意：Docker 发布端口会绕过 UFW 入站过滤，真正的边界是编排只发布了 80/443，**绝不要额外发布 3306**。云厂商安全组也要同步放行 22/80/443。

另外确认 `deploy/mysql/my-2c2g.cnf` 是 `0644`：MySQL 会静默忽略 world-writable 的配置文件（`deploy.sh` 发版前会自动修正一次）。

如果 GHCR 镜像是私有的，宿主机先登录一次（PAT 只需 `read:packages`）：

```bash
echo "<PAT>" | docker login ghcr.io -u <GitHub 用户名> --password-stdin
```

### 2.2 填写生产变量

```bash
cp deploy/.env.prod.example deploy/.env.prod
chmod 600 deploy/.env.prod
vi deploy/.env.prod   # 至少改 SITE_HOST 与 SIYIGE_RELEASE
```

`SIYIGE_RELEASE` 必须等于 GitHub Actions 推送的 tag（例如 `v1.0.0`），否则拉不到镜像。

### 2.3 一键启动

```bash
sudo bash deploy/scripts/deploy.sh v1.0.0
```

脚本按顺序执行：拉取镜像 → 启动并等待 MySQL healthy → `migrate up` → 幂等刷新业务表授权 → 替换 app → 替换 edge → 探活 `https://$SITE_HOST/api/health/ready` → `docker image prune -f`。

首次上线证书签发通常需要 10–60 秒；若探活失败先看日志：

```bash
docker compose -f deploy/compose.prod.yaml logs --tail=100 edge
```

## 3. 日常零压力升级（约 3 秒停机内）

1. 在 GitHub 上打 `v*` 标签，或在 Actions 里手动运行「生产镜像（GHCR）」并填写版本号；
2. 等三个镜像构建完成（`app` / `edge` / `migrate`）；
3. 服务器上执行：

```bash
cd /opt/siyige
sudo bash deploy/scripts/deploy.sh v1.0.1
```

只会重建 `app` 与 `edge`，MySQL 不动。`docker image prune -f` 会清掉悬空旧层，避免小盘写满。

回退：把上一版本号重新传给脚本。数据库只支持前向迁移，回退前先确认旧镜像与新 Schema 兼容。

也可以在启动前先验证编排：

```bash
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml config --quiet
```

## 4. 定时备份与恢复演练

### 4.1 每日备份（宿主机 cron，零常驻）

```bash
chmod 0755 deploy/scripts/backup-daily.sh
sudo bash deploy/scripts/backup-daily.sh          # 先手动跑一次
crontab -e
# 加入：
15 3 * * * /opt/siyige/deploy/scripts/backup-daily.sh >> /var/log/siyige-backup.log 2>&1
```

行为：`mysqldump --single-transaction --routines --triggers` → gzip → 落盘 `/var/backups/siyige/siyige-<UTC时间>.sql.gz`；自动删除 7 天前备份；用 `flock` 防并发。

建议开启加密与异地：在 `.env.prod` 设置 `BACKUP_AGE_RECIPIENT=age1...`（需安装 `age`），备份变成 `.sql.gz.age`；再设置 `BACKUP_RCLONE_REMOTE=r2:siyige-backup`（需安装并配置 `rclone`），每天多一份对象存储副本。

### 4.2 恢复演练（别直接覆盖生产）

```bash
# 0) 校验备份完整性
gunzip -t /var/backups/siyige/siyige-20261201T031500Z.sql.gz

# 1) 起一个一次性 MySQL（独立容器，用完即删）
docker run -d --name siyige-restore -e MYSQL_ROOT_PASSWORD=restore-check-only mysql:8.4.13
until docker exec siyige-restore mysqladmin ping -uroot -prestore-check-only --silent; do sleep 2; done

# 2) 导入（dump 里带 CREATE DATABASE / USE）
gunzip -c /var/backups/siyige/siyige-20261201T031500Z.sql.gz |
  docker exec -i siyige-restore mysql -uroot -prestore-check-only

# 3) 抽查
docker exec siyige-restore mysql -uroot -prestore-check-only -e \
  "SELECT COUNT(*) AS topics FROM siyige_deploy.topics; SELECT COUNT(*) AS users FROM siyige_deploy.users;"

# 4) 清理
docker rm -f siyige-restore
```

## 5. 上线前 5 分钟核对清单

| 检查项 | 命令 / 动作 | 通过标准 |
| --- | --- | --- |
| DNS | `dig +short $SITE_HOST` | 指到本机公网 IP |
| HTTP 跳转 | `curl -sI http://$SITE_HOST` | `308`，Location 为 `https://...` |
| 证书 | `curl -sI https://$SITE_HOST` | 200，证书域名正确且未过期 |
| 健康 | `curl -fsS https://$SITE_HOST/api/health/ready` | `{"status":"ready"}` |
| 边缘防护 | `curl -s -o /dev/null -w '%{http_code}' https://$SITE_HOST/health` | `404` |
| SSE | 浏览器开一局，提交发言观察逐字输出 | 增量出现，不是整段一次性出现 |
| BYOK | 设置页保存个人 Key 后发一条模型请求 | 请求成功；浏览器存储里没有 Key 明文 |
| 内存 | `docker stats --no-stream`、`free -m` | 三容器合计常驻 < 900MB，Swap 基本不用 |
| 外部探活 | 任意 uptime 监控打 `/api/health/ready` | 5 分钟粒度持续 200 |
| 日志轮转 | `docker compose -f deploy/compose.prod.yaml logs --tail=20` | 无证书错误、无重复报错 |

## 6. 目录说明与归档

| 路径 | 作用 |
| --- | --- |
| [compose.prod.yaml](compose.prod.yaml) | **生产唯一入口**：3 容器 + 一次性迁移 profile |
| [mysql/my-2c2g.cnf](mysql/my-2c2g.cnf) | 2C2G 低内存 MySQL 配置 |
| [caddy/Caddyfile](caddy/Caddyfile) | 自动 HTTPS、安全头、SSE 不缓冲、413 JSON |
| [scripts/init-host-2c2g.sh](scripts/init-host-2c2g.sh) | 宿主机首次初始化（Swap / 密钥 / UFW 提示） |
| [scripts/deploy.sh](scripts/deploy.sh) | 一键发版 |
| [scripts/backup-daily.sh](scripts/backup-daily.sh) | 零常驻每日备份 |
| [Dockerfile](Dockerfile) | `app` / `migrate` / `edge`（Nginx，历史兼容）/ `edge-caddy` |

仅作兼容归档、不要用于生产：

- `compose.yaml`、`compose.trial.yaml`、`compose.trial-network.yaml`：T07 隔离演练与 Nginx/手挂 TLS 方案；
- `compose.byok.yaml`：旧版叠加启用 BYOK 的方式，生产已默认开启；
- `ops/backup`：常驻备份容器方案，已被宿主机 cron 取代；
- `ops/health`、`infra/demo`、`infra/sse`、`infra/strategy-fake`：本地演示与验收辅助。

`Dockerfile` 里保留 Nginx 的 `edge` 目标，是为了不破坏既有的 `backend/internal/platform/t07_nginx_test.go` 契约；生产镜像请使用 `edge-caddy`。

## 7. 本地校验说明

这些检查都在本地离线/隔离环境完成，不连生产、不调用真实付费模型：

- `docker compose -f deploy/compose.prod.yaml --env-file <临时 env> --profile migration config`：编排语法、网络、密钥与内存限额合法；
- `caddy validate`：Caddyfile 语法通过，并实测点段穿越 404、`/health` 404、`/assets/*` 的 zstd + immutable 缓存、SPA 回落、超限请求返回受控 413 JSON；
- MySQL 8.4.13 实际启动校验 `mysql/my-2c2g.cnf` 参数被接受；
- 三个脚本通过 `bash -n` 语法检查；
- `go test ./internal/platform/...` 与 `cd backend/tools/migrate && go test -run TestDeployGrants` 通过。

真实 HTTPS 签发、公网 SSE 逐字输出与 BYOK 真实模型调用需要在目标机器上按第 5 节清单验收。
