#!/usr/bin/env bash
# 思弈阁 2C2G 宿主机每日逻辑备份（零常驻容器）。
#
# 推荐 crontab（root）：
#   15 3 * * * /opt/siyige/deploy/scripts/backup-daily.sh >> /var/log/siyige-backup.log 2>&1
#
# 行为：
#   * 通过 docker compose exec 在 mysql 容器内跑 mysqldump --single-transaction；
#   * 落盘到 ${SIYIGE_BACKUP_DIR}（默认 /var/backups/siyige），自动删除 7 天前备份；
#   * 设置 BACKUP_AGE_RECIPIENT（age 公钥）后，先加密再落盘，强烈建议开启；
#   * 设置 BACKUP_RCLONE_REMOTE 后，再同步一份到对象存储（R2 / OSS 等）。

set -Eeuo pipefail

log() { printf '[backup %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { printf '[backup] 错误：%s\n' "$*" >&2; exit 1; }

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
deploy_dir="$(cd -- "${script_dir}/.." && pwd)"
env_file="${SIYIGE_ENV_FILE:-${deploy_dir}/.env.prod}"
[[ -f "${env_file}" ]] || die "缺少 ${env_file}"

# 优先使用已导出的环境变量，其次读取 .env.prod（不 source，避免执行任意命令）。
read_env() {
    awk -v key="$1" -F= '$1 == key { sub(/^[^=]*=/, ""); gsub(/\r/, ""); print; exit }' "${env_file}"
}
setting() {
    local name="$1" value="${!1:-}"
    [[ -n "${value}" ]] || value="$(read_env "${name}")"
    printf '%s' "${value}"
}

backup_dir="$(setting SIYIGE_BACKUP_DIR)"
backup_dir="${backup_dir:-/var/backups/siyige}"
keep_days="$(setting SIYIGE_BACKUP_KEEP_DAYS)"
keep_days="${keep_days:-7}"
age_recipient="$(setting BACKUP_AGE_RECIPIENT)"
rclone_remote="$(setting BACKUP_RCLONE_REMOTE)"

[[ "${keep_days}" =~ ^[0-9]+$ ]] && (( keep_days >= 1 )) || die "SIYIGE_BACKUP_KEEP_DAYS 必须是正整数"
[[ "${backup_dir}" == /* ]] || die "SIYIGE_BACKUP_DIR 必须是绝对路径"

compose=(docker compose --project-directory "${deploy_dir}" --env-file "${env_file}" -f "${deploy_dir}/compose.prod.yaml")

umask 077
install -d -m 0700 "${backup_dir}"

# 同一时间只允许一个备份实例。
exec 9>"${backup_dir}/.backup.lock"
flock -n 9 || die "已有备份在运行"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
extension=".sql.gz"
[[ -n "${age_recipient}" ]] && extension=".sql.gz.age"
target="${backup_dir}/siyige-${timestamp}${extension}"
partial="${target}.partial"

cleanup() { rm -f -- "${partial}"; }
trap cleanup EXIT

dump_database() {
    # 容器内 root 走本地 socket；口令只写入短寿命 defaults 文件，不出现在命令行。
    # --single-transaction 保证一致性快照且不锁表。
    "${compose[@]}" exec -T mysql bash -s <<'EOS'
set -euo pipefail
umask 077
cfg="$(mktemp)"
trap 'rm -f -- "$cfg"' EXIT
printf '[client]\nuser=root\npassword=%s\nhost=localhost\n' "$(cat /run/secrets/root_password)" >"$cfg"
mysqldump --defaults-extra-file="$cfg" --single-transaction --quick --routines --triggers \
    --no-tablespaces --set-gtid-purged=OFF --databases "$MYSQL_DATABASE"
EOS
}

log "开始备份 -> ${target}"
if [[ -n "${age_recipient}" ]]; then
    command -v age >/dev/null 2>&1 || die "设置了 BACKUP_AGE_RECIPIENT 但未安装 age"
    dump_database | gzip -c | age -r "${age_recipient}" -o "${partial}"
else
    log "警告：未设置 BACKUP_AGE_RECIPIENT，备份为未加密明文"
    dump_database | gzip -c >"${partial}"
fi

[[ -s "${partial}" ]] || die "备份文件为空"
mv -- "${partial}" "${target}"
chmod 0600 "${target}"
log "备份完成：$(du -h -- "${target}" | cut -f1)"

# 只清理本脚本命名的旧文件，避免误删目录里的其他内容。
find "${backup_dir}" -maxdepth 1 -type f -name 'siyige-*.sql.gz*' -mtime +"${keep_days}" -print -delete |
    while IFS= read -r removed; do log "清理旧备份：${removed}"; done

if [[ -n "${rclone_remote}" ]]; then
    command -v rclone >/dev/null 2>&1 || die "设置了 BACKUP_RCLONE_REMOTE 但未安装 rclone"
    log "同步到 ${rclone_remote}"
    rclone copy --immutable --no-traverse "${target}" "${rclone_remote}"
fi

log "完成"
