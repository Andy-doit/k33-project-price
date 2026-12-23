#!/usr/bin/env bash
# Tắt đăng nhập bằng mật khẩu và đăng nhập root qua SSH (chạy bằng root, SAU khi đã
# đăng nhập thử được "ssh deploy@<IP>" bằng key). Giữ nguyên cửa sổ SSH đang mở cho tới khi thử lại xong.
# Chạy có terminal để gõ được mật khẩu: ssh -t root@<IP> 'bash /root/harden-ssh.sh'
set -Eeuo pipefail
DEPLOY_USER="${DEPLOY_USER:-deploy}"
[ "$(id -u)" = 0 ] || { echo "Chạy bằng root" >&2; exit 1; }
AUTH="/home/$DEPLOY_USER/.ssh/authorized_keys"
[ -s "$AUTH" ] || { echo "Chưa có SSH key cho $DEPLOY_USER ($AUTH trống): dừng để khỏi tự khoá mình ngoài máy" >&2; exit 1; }
# deploy cần sudo để quản trị máy sau khi tắt root (hỏi mật khẩu của deploy)
if ! passwd -S "$DEPLOY_USER" | awk '{print $2}' | grep -q '^P$'; then
  echo "Đặt mật khẩu cho $DEPLOY_USER (dùng khi gõ sudo):"
  passwd "$DEPLOY_USER"
fi
usermod -aG sudo "$DEPLOY_USER"
# Tên bắt đầu bằng 00: sshd lấy giá trị ở file đọc trước, mà ảnh Ubuntu trên VPS thường có sẵn
# 50-cloud-init.conf bật PasswordAuthentication. Đặt sau nó thì cấu hình này không có tác dụng.
rm -f /etc/ssh/sshd_config.d/90-k33-hardening.conf
cat > /etc/ssh/sshd_config.d/00-k33-hardening.conf <<CONF
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
MaxAuthTries 4
CONF
sshd -t
systemctl reload ssh
echo "sshd đang dùng:"
sshd -T | grep -Ei '^(passwordauthentication|permitrootlogin|kbdinteractiveauthentication) '
echo "Đã tắt đăng nhập mật khẩu và root. Mở cửa sổ mới thử: ssh $DEPLOY_USER@<IP> rồi 'sudo -v'."
