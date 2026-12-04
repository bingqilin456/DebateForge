#!/usr/bin/env bash
# 思弈阁 2C2G 生产发版脚本：拉取镜像 -> 等 MySQL -> 迁移 -> 刷新授权 -> 平滑替换 app/edge。
#
# 用法：bash deploy/scripts/deploy.sh v1.0.0
# 前置：deploy/.env.prod 已就绪（chmod 600），镜像已由 GitHub Actions 推送到 GHCR。

set -Eeuo pipefail

log() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { printf '[deploy] 错误：%s\n' "$*" >&2; exit 1; }

release="${1:-}"
[[ -n "${release}" ]] || die "用法：$0 <版本号，例如 v1.0.0>"
[[ "${release}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || die "版本号只允许字母、数字与 . _ -"

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
deploy_dir="$(cd -- "${script_dir}/.." && pwd)"
env_file="${SIYIGE_ENV_FILE:-${deploy_dir}/.env.prod}"
[[ -f "${env_file}" ]] || die "缺少 ${env_file}，请从 deploy/.env.prod.example 复制"
[[ "$(stat -c %a "${env_file}")" == "600" ]] || log "警告：${env_file} 权限不是 600"

# 只读取需要的键，不 source 环境文件，避免执行文件里的任意命令。
read_env() {
    awk -v key="$1" -F= '$1 == key { sub(/^[^=]*=/, ""); gsub(/\r/, ""); print; exit }' "${env_file}"
}
site_host="$(read_env SITE_HOST)"
[[ -n "${site_host}" ]] || die "${env_file} 中 SITE_HOST 为空"

export SIYIGE_RELEASE="${release}"
compose=(docker compose --project-directory "${deploy_dir}" --env-file "${env_file}" -f "${deploy_dir}/compose.prod.yaml")

# MySQL 会静默忽略 world-writable 的配置文件（例如解压后权限变成 0666）。
chmod 0644 "${deploy_dir}/mysql/my-2c2g.cnf"

wait_healthy() {
    local service="$1" timeout="${2:-180}" waited=0 health=""
    while (( waited < timeout )); do
        health="$("${compose[@]}" ps --format '{{.Health}}' "${service}" 2>/dev/null | head -n1 | tr -d '\r')"
        [[ "${health}" == "healthy" ]] && return 0
        sleep 3
        waited=$((waited + 3))
    done
    "${compose[@]}" ps "${service}" >&2 || true
    die "${service} 在 ${timeout}s 内未变为 healthy（最后状态：${health:-unknown}）"
}

# ---------- 1. 拉取指定版本镜像 ----------
log "拉取 ${release} 镜像"
"${compose[@]}" --profile migration pull

# ---------- 2. MySQL 就绪 ----------
log "启动/复用 MySQL 并等待健康"
"${compose[@]}" up -d mysql
wait_healthy mysql 240

# ---------- 3. 一次性前向迁移 ----------
log "执行 migrate up"
"${compose[@]}" run --rm --no-deps migrate up

# ---------- 4. 幂等刷新业务表最小权限 ----------
# grant-app.sql 只包含 GRANT（可重复执行），由容器内 root socket 账户执行。
log "刷新应用账号授权"
"${compose[@]}" exec -T mysql bash -c 'exec bash /opt/siyige/mysql-client.sh root < /opt/siyige/grant-app.sql'

# ---------- 5. 平滑替换 app 与 edge ----------
log "更新 app"
"${compose[@]}" up -d --no-deps app
wait_healthy app 120

log "更新 edge"
"${compose[@]}" up -d --no-deps edge
wait_healthy edge 90

# ---------- 6. 外部探活 ----------
log "探活 https://${site_host}/api/health/ready"
probe_ok=false
for _ in $(seq 1 20); do
    if curl -fsS --max-time 10 -o /dev/null "https://${site_host}/api/health/ready"; then
        probe_ok=true
        break
    fi
    sleep 3
done
[[ "${probe_ok}" == true ]] || {
    log "探活失败；证书可能仍在签发（首次上线常见）。"
    log "查看日志：docker compose -f deploy/compose.prod.yaml logs --tail=80 edge app"
    exit 1
}

# ---------- 7. 清理悬空镜像，防止 40GB 小盘被旧层撑爆 ----------
docker image prune -f >/dev/null

log "完成：${release}"
"${compose[@]}" ps
log "回退方式：重新执行本脚本并传入上一版本号（数据库只支持前向迁移，回退前先确认兼容性）。"
