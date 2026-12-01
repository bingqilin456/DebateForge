#!/usr/bin/env bash
# 思弈阁 2C2G 公网宿主机首次初始化参考脚本（Debian / Ubuntu，root 执行）。
#
# 做三件事：
#   1. 创建 2GB Swap 并设置 vm.swappiness=10；
#   2. 生成 /etc/siyige/secrets/ 下 4 个 64 位十六进制密钥（绝不覆盖已有文件）；
#   3. 打印只放行 22/80/443 的 UFW 建议（不自动修改防火墙）。
#
# 用法：sudo bash deploy/scripts/init-host-2c2g.sh

set -Eeuo pipefail

log() { printf '[init-host] %s\n' "$*"; }
die() { printf '[init-host] 错误：%s\n' "$*" >&2; exit 1; }

[[ "${EUID}" -eq 0 ]] || die "请用 root（sudo）执行"
[[ "$(uname -s)" == "Linux" ]] || die "本脚本只支持 Linux"
command -v docker >/dev/null 2>&1 || die "未找到 docker，请先安装 Docker Engine 28+"
docker compose version >/dev/null 2>&1 || die "缺少 docker compose v2 插件"

swap_file="${SIYIGE_SWAP_FILE:-/swapfile}"
swap_size="${SIYIGE_SWAP_SIZE:-2G}"
secrets_dir="${SIYIGE_SECRETS_DIR:-/etc/siyige/secrets}"

log "Docker: $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
log "Compose: $(docker compose version --short)"

# ---------- 1. Swap ----------
if swapon --show=NAME --noheadings 2>/dev/null | grep -qx -- "${swap_file}"; then
    log "Swap 已启用：${swap_file}"
else
    if [[ -e "${swap_file}" ]]; then
        log "发现已有 ${swap_file}，直接启用"
    else
        log "创建 ${swap_size} Swap：${swap_file}"
        # fallocate 在部分文件系统（如 btrfs）不可用，失败则退回 dd。
        fallocate -l "${swap_size}" "${swap_file}" 2>/dev/null ||
            dd if=/dev/zero of="${swap_file}" bs=1M count=2048 status=none
        chmod 0600 "${swap_file}"
        mkswap "${swap_file}" >/dev/null
    fi
    swapon "${swap_file}"
fi

if ! grep -qE "^[^#]*[[:space:]]${swap_file//\//\\/}[[:space:]]" /etc/fstab 2>/dev/null; then
    printf '%s none swap sw 0 0\n' "${swap_file}" >>/etc/fstab
    log "已写入 /etc/fstab，重启后自动挂载 Swap"
fi

printf 'vm.swappiness = 10\n' >/etc/sysctl.d/99-siyige.conf
sysctl --system >/dev/null
log "vm.swappiness=$(sysctl -n vm.swappiness)"

# ---------- 2. 密钥 ----------
install -d -m 0700 -o root -g root "${secrets_dir}"

generate_secret() {
    local name="$1" path="${secrets_dir}/$1.txt"
    if [[ -e "${path}" ]]; then
        log "保留已有 ${path}（不覆盖）"
    else
        # noclobber 防止检查与写入之间被其他进程抢先创建。
        (
            set -o noclobber
            umask 077
            head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' >"${path}"
        ) || die "生成 ${path} 失败"
        chmod 0600 "${path}"
        log "已生成 ${path}"
    fi
    [[ "$(wc -c <"${path}")" -eq 64 ]] || die "${path} 不是 64 位十六进制密钥"
    [[ "$(cat "${path}")" =~ ^[a-f0-9]{64}$ ]] || die "${path} 含非法字符"
}

for name in root app migrator byok_master_key; do
    generate_secret "${name}"
done

log "密钥目录 ${secrets_dir}（权限 $(stat -c %a "${secrets_dir}")）"
ls -l "${secrets_dir}"

# ---------- 3. 防火墙建议 ----------
cat <<'EOF'

[init-host] 防火墙建议（未自动执行，请核对后手动运行）：

    ufw default deny incoming
    ufw default allow outgoing
    ufw allow 22/tcp     # SSH
    ufw allow 80/tcp     # HTTP，用于 ACME 校验与 308 跳转
    ufw allow 443/tcp    # HTTPS
    ufw allow 443/udp    # HTTP/3
    ufw enable

注意：
  * Docker 发布端口（compose 的 ports）会绕过 UFW 的入站过滤，
    真正的边界是 compose.prod.yaml 只发布了 80/443，绝不要额外发布 3306。
  * 如果云厂商还有安全组，请同步只放行 22/80/443。

[init-host] 下一步：
  1. cp deploy/.env.prod.example deploy/.env.prod && chmod 600 deploy/.env.prod
  2. 修改 SITE_HOST / SIYIGE_RELEASE，并确认域名 A 记录已指到本机公网 IP
  3. sudo bash deploy/scripts/deploy.sh v1.0.0
EOF
