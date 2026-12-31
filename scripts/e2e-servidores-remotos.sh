#!/usr/bin/env bash
# Servidores SFTP y FTP de PRUEBA para el recorrido del Lote 134 (web-app/e2e/lote134-sftp-ftp.spec.ts). Solo escuchan en 127.0.0.1 y
# solo sirven dos carpetas desechables; son para el CI y para la máquina de desarrollo, nunca para TEST ni producción.
#   · SFTP en 127.0.0.1:2222, usuario «teikem» / «clave-sftp», encerrado en /srv/teikem-sftp; los archivos van en /datos
#     (la raíz del encierro tiene que ser de root y sin escritura para los demás: por eso la carpeta de trabajo es una de adentro).
#   · FTP (sin cifrar) en 127.0.0.1:2121, usuario «teikemftp» / «clave-ftp», encerrado en /srv/teikem-ftp.
# Las carpetas de trabajo llevan permisos heredados (ACL) para que lo que escribe quien corre las pruebas lo puedan mover los servidores.
# Uso (como root, o con sudo):  scripts/e2e-servidores-remotos.sh [usuario-que-corre-las-pruebas]
# Después, al correr Playwright:
#   REMOTE_TEST_SFTP_ROOT=/srv/teikem-sftp/datos REMOTE_TEST_SFTP_PREFIX=/datos REMOTE_TEST_FTP_ROOT=/srv/teikem-ftp REMOTE_TEST_FTP_USER=teikemftp
set -euo pipefail
RUNNER="${1:-$(id -un)}"
export DEBIAN_FRONTEND=noninteractive
command -v sshd >/dev/null && command -v vsftpd >/dev/null && command -v setfacl >/dev/null || { apt-get update -qq; apt-get install -y -qq openssh-server vsftpd acl >/dev/null; }

id teikem >/dev/null 2>&1 || useradd --no-create-home --shell /bin/bash teikem
id teikemftp >/dev/null 2>&1 || useradd --no-create-home --home-dir /srv/teikem-ftp --shell /bin/bash teikemftp
usermod --home /srv/teikem-ftp teikemftp   # vsftpd entra primero a la carpeta del usuario: si no existe, rechaza la sesión
echo 'teikem:clave-sftp' | chpasswd
echo 'teikemftp:clave-ftp' | chpasswd

# ---- carpetas: lo que cree quien corre las pruebas lo pueden leer, mover y renombrar los dos usuarios de los servidores (y al revés)
mkdir -p /srv/teikem-sftp/datos /srv/teikem-ftp
chown root:root /srv/teikem-sftp && chmod 755 /srv/teikem-sftp
for d in /srv/teikem-sftp/datos /srv/teikem-ftp; do
  chmod 777 "$d"
  setfacl -m "u:teikem:rwx,u:teikemftp:rwx,u:${RUNNER}:rwx" "$d"
  setfacl -d -m "u:teikem:rwx,u:teikemftp:rwx,u:${RUNNER}:rwx,o::rwx" "$d"
done

# ---- SFTP: un sshd aparte (no toca el del sistema)
CONF=/etc/teikem-e2e
mkdir -p "$CONF" /run/sshd
[ -f "$CONF/host_key" ] || ssh-keygen -q -t ed25519 -N '' -f "$CONF/host_key"
cat > "$CONF/sshd_config" <<EOF
Port 2222
ListenAddress 127.0.0.1
HostKey $CONF/host_key
PidFile $CONF/sshd.pid
UsePAM yes
PasswordAuthentication yes
KbdInteractiveAuthentication no
PubkeyAuthentication no
AllowUsers teikem
Subsystem sftp internal-sftp
ChrootDirectory /srv/teikem-sftp
ForceCommand internal-sftp -u 0000
EOF
[ -f "$CONF/sshd.pid" ] && kill "$(cat "$CONF/sshd.pid")" 2>/dev/null || true
/usr/sbin/sshd -f "$CONF/sshd_config"

# ---- FTP: vsftpd aparte
mkdir -p /var/run/vsftpd/empty
cat > "$CONF/vsftpd.conf" <<EOF
listen=YES
listen_ipv6=NO
listen_address=127.0.0.1
listen_port=2121
background=YES
anonymous_enable=NO
local_enable=YES
write_enable=YES
local_umask=000
chroot_local_user=YES
allow_writeable_chroot=YES
local_root=/srv/teikem-ftp
userlist_enable=YES
userlist_deny=NO
userlist_file=$CONF/vsftpd.users
pasv_enable=YES
pasv_address=127.0.0.1
pasv_min_port=21100
pasv_max_port=21110
pam_service_name=vsftpd
secure_chroot_dir=/var/run/vsftpd/empty
seccomp_sandbox=NO
EOF
echo teikemftp > "$CONF/vsftpd.users"
pkill -f "vsftpd $CONF/vsftpd.conf" 2>/dev/null || true
/usr/sbin/vsftpd "$CONF/vsftpd.conf"

sleep 1
(exec 3<>/dev/tcp/127.0.0.1/2222) 2>/dev/null || { echo "el SFTP de prueba no abrió en :2222" >&2; exit 1; }
(exec 3<>/dev/tcp/127.0.0.1/2121) 2>/dev/null || { echo "el FTP de prueba no abrió en :2121" >&2; exit 1; }
echo "SFTP de prueba en 127.0.0.1:2222 (/srv/teikem-sftp/datos) y FTP en 127.0.0.1:2121 (/srv/teikem-ftp)"
