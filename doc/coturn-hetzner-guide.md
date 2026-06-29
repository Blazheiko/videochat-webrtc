# 🚀 Розгортання Coturn TURN/STUN server на Hetzner

> **Що таке Coturn?**  
> Coturn — це open-source реалізація STUN/TURN servers, які використовуються у WebRTC для встановлення peer-to-peer з'єднань між клієнтами, що перебувають за NAT або firewalls. Без TURN server відеодзвінки та голосові чати можуть не працювати приблизно у 15-20% випадків.

---

## 📋 Зміст

1. [Створення SSH key](#крок-0-створення-ssh-key)
2. [Створення VPS на Hetzner](#крок-1-створення-vps-на-hetzner)
3. [Налаштування Firewall у Hetzner Cloud](#крок-2-налаштування-firewall-у-hetzner-cloud)
4. [Первинне налаштування server](#крок-3-первинне-налаштування-server)
5. [Оптимізація network stack](#крок-35-оптимізація-network-stack)
6. [Отримання domain і SSL certificate](#крок-4-отримання-domain-і-ssl-certificate)
7. [Встановлення Coturn](#крок-5-встановлення-coturn)
8. [Конфігурація Coturn](#крок-6-конфігурація-coturn)
9. [Керування користувачами та authentication](#крок-7-керування-користувачами-та-authentication)
10. [Генерація TURN tokens на TypeScript backend](#крок-8-генерація-turn-tokens-на-typescript-backend)
11. [Налаштування прав і запуск](#крок-9-налаштування-прав-і-запуск)
12. [Авторотація SSL certificates](#крок-10-авторотація-ssl-certificates)
13. [Monitoring](#крок-11-monitoring)
14. [Перевірка роботи](#крок-12-перевірка-роботи)

---

## Крок 0. Створення SSH key

> **Навіщо?** SSH keys — це криптографічна пара: public key + private key. Замість password server перевіряє digital signature. Це значно безпечніше, бо passwords можна підібрати brute force, а keys — ні.

### На Windows (PowerShell або Git Bash)

```powershell
# Створює пару keys: id_ed25519 (private) і id_ed25519.pub (public)
# ed25519 — сучасний і швидкий algorithm, кращий за RSA
ssh-keygen -t ed25519 -C "your_email@example.com"

# System запитає, куди зберегти (натисніть Enter для default path)
# Потім попросить ввести passphrase (password до key) — рекомендовано задати

# Переглянути public key (він знадобиться під час створення server)
cat ~/.ssh/id_ed25519.pub
```

### На macOS / Linux

```bash
# Створюємо key
ssh-keygen -t ed25519 -C "your_email@example.com"

# Додаємо key в ssh-agent (щоб не вводити passphrase щоразу)
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519

# Копіюємо public key у clipboard
# macOS:
pbcopy < ~/.ssh/id_ed25519.pub
# Linux:
xclip -selection clipboard < ~/.ssh/id_ed25519.pub

# Або просто виводимо й копіюємо вручну
cat ~/.ssh/id_ed25519.pub
```

### Структура файлів

```
~/.ssh/
├── id_ed25519        ← PRIVATE key (нікому не передавати!)
└── id_ed25519.pub    ← Public key (додаємо на server)
```

> ⚠️ **Важливо:** Private key (`id_ed25519`) — це ваш "password". Ніколи не публікуйте його, не надсилайте й не додавайте в Git repository.

---

## Крок 1. Створення VPS на Hetzner

> **Навіщо Hetzner?** Hetzner пропонує хороше співвідношення ціна/якість для європейських servers. Для TURN server важливі якісний network channel і низька latency.

1. Зареєструйтеся на **[cloud.hetzner.com](https://cloud.hetzner.com)**
2. Натисніть **New Project** → введіть назву → **Add Server**
3. Оберіть параметри:

| Параметр | Рекомендація | Причина |
|---|---|---|
| **Location** | Nuremberg або Helsinki | Найближчий до ваших users |
| **OS** | **Ubuntu 22.04 LTS** | Long-term support, широка документація |
| **Type** | **CX21** (2 vCPU, 4 GB RAM) | Достатньо для ~200 одночасних connections |
| **Networking** | IPv4 + IPv6 | Потрібні обидва для повного coverage |
| **SSH Key** | Додайте public key | Скопіюйте вміст `id_ed25519.pub` |

4. Після створення запишіть **public IP** server — далі він буде використовуватися як `YOUR_SERVER_IP`

> 💡 **Вибір тарифу:** CX21 справляється з ~200 одночасними TURN sessions. Якщо плануєте більше — беріть CX31 (4 vCPU, 8 GB RAM). TURN server переважно навантажує network, а не CPU.

---

## Крок 2. Налаштування Firewall у Hetzner Cloud

> **Навіщо?** Firewall — перша лінія захисту. Він блокує всі incoming connections, крім дозволених, захищаючи server від атак ще до того, як traffic досягне operating system.

Перейдіть: **Hetzner Console → Firewalls → Create Firewall**

### Вхідні правила (Inbound) — ДОЗВОЛИТИ:

| Protocol | Port | Призначення | Пояснення |
|---|---|---|---|
| TCP | 22 | SSH | Керування server. Обмежте своїм IP! |
| TCP | 3478 | STUN/TURN | Основний port для WebRTC |
| UDP | 3478 | STUN/TURN | UDP обов'язковий для media traffic |
| TCP | 5349 | TURN over TLS | Зашифровані connections |
| UDP | 5349 | TURN over TLS | Зашифрований UDP |
| UDP | 49152–65535 | RTP Media Relay | Діапазон ports для передачі media |

### Усе інше — ЗАБЛОКУВАТИ

> За замовчуванням Hetzner блокує все, що не вказано явно — це правильна поведінка.

**Прив'яжіть Firewall до server** — у налаштуваннях Firewall натисніть "Apply to resources" і виберіть ваш server.

> ⚠️ **SSH security:** У правилі для port 22 у полі Source вкажіть ваш домашній IP (`ваш.ip.адрес/32`). Дізнатися свій IP: [whatismyip.com](https://whatismyip.com)

---

## Крок 3. Первинне налаштування server

> **Навіщо?** Налаштовуємо базову security: створюємо непривілейованого user, вимикаємо root login і додаємо другий шар firewall прямо в OS.

```bash
# Підключаємося через SSH (використовуємо наш key)
ssh root@YOUR_SERVER_IP

# Оновлюємо всі packages до актуальних версій
# Це важливо — закриває відомі vulnerabilities
apt update && apt upgrade -y

# Створюємо звичайного user замість роботи від root
# root має доступ до всього — це небезпечно
adduser devops
usermod -aG sudo devops

# Копіюємо authorized SSH keys для нового user
rsync --archive --chown=devops:devops ~/.ssh /home/devops
```

### Посилення SSH security

```bash
# Відкриваємо SSH config
nano /etc/ssh/sshd_config
```

Знайдіть і змініть такі рядки:

```
# Забороняємо login під root — якщо зламають, отримають обмежений доступ
PermitRootLogin no

# Забороняємо login через password — тільки через key
PasswordAuthentication no

# Додатково можна обмежити users
AllowUsers devops
```

```bash
# Застосовуємо зміни
systemctl restart sshd

# Налаштовуємо UFW — firewall на рівні OS (другий рівень захисту)
ufw default deny incoming     # Блокуємо все incoming за замовчуванням
ufw default allow outgoing    # Дозволяємо все outgoing

# SSH тільки з вашого IP
ufw allow from YOUR_HOME_IP to any port 22

# TURN/STUN ports
ufw allow 3478/tcp
ufw allow 3478/udp
ufw allow 5349/tcp
ufw allow 5349/udp

# Діапазон ports для media
ufw allow 49152:65535/udp

# Увімкнути firewall
ufw enable

# Перевірити правила
ufw status numbered
```

> 💡 Тепер підключайтеся як `ssh devops@YOUR_SERVER_IP`

---

## Крок 3.5. Оптимізація network stack

> **Навіщо?** Coturn обробляє велику кількість UDP packets — media traffic дуже інтенсивний. За замовчуванням Linux kernel налаштований на помірні навантаження. Без tuning за великої кількості connections почнуться packet loss, ривки в audio і video. Ці налаштування збільшують buffers, через які kernel приймає й надсилає UDP datagrams, і піднімають ліміт open file descriptors (кожне connection — це file у Linux).

```bash
# Створюємо окремий kernel configuration file для Coturn
# Зберігати в окремому файлі краще, ніж редагувати /etc/sysctl.conf —
# легше відстежувати й відкотити зміни
sudo nano /etc/sysctl.d/60-coturn-tuning.conf
```

Вставте вміст:

```ini
# ── UDP buffers ──────────────────────────────────────────────────────────────
# Максимальний розмір receive/send buffer для всіх sockets
# 16 MB замість default 212 KB — критично для високонавантаженого TURN
net.core.rmem_max=16777216
net.core.wmem_max=16777216

# Мінімальний гарантований buffer для UDP sockets
net.ipv4.udp_rmem_min=16384
net.ipv4.udp_wmem_min=16384

# ── File descriptors ─────────────────────────────────────────────────────
# Кожне TURN connection = file descriptor
# Піднімаємо ліміт із default ~100K до 1M
fs.file-max=1000000

# ── Packet queue ──────────────────────────────────────────────────────────
# Максимальна довжина queue incoming packets на network interface
# За пікового навантаження без цього налаштування packets drop на рівні kernel
net.core.netdev_max_backlog=2000
```

```bash
# Застосовуємо налаштування без reboot
sudo sysctl -p /etc/sysctl.d/60-coturn-tuning.conf

# Перевіряємо, що застосувалося
sysctl net.core.rmem_max
# Має вивести: net.core.rmem_max = 16777216
```

> 💡 Налаштування зберігаються після reboot автоматично — файли з `/etc/sysctl.d/` застосовуються під час system startup.

---

## Крок 4. Отримання domain і SSL certificate

> **Навіщо SSL?** Сучасні browsers вимагають HTTPS/WSS для WebRTC. Без TLS багато browsers відмовляться використовувати TURN server. Крім того, TLS шифрує всі дані між client і server.

### Налаштування DNS

У панелі вашого DNS provider додайте records:

```
turn.yourdomain.com    A       YOUR_V4_IP
turn.yourdomain.com    AAAA    YOUR_V6_IP
```

> 💡 IPv6 address вашого server можна знайти в панелі Hetzner Cloud на сторінці server. Record AAAA потрібен, щоб clients з IPv6 підключалися напряму, без translation.

Зачекайте 5-15 хвилин для DNS propagation. Перевірити: `nslookup turn.yourdomain.com`

### Отримання Let's Encrypt certificate

```bash
# Встановлюємо Certbot — utility для отримання безкоштовних SSL certificates
apt install -y certbot

# Тимчасово відкриваємо port 80 — Certbot має підтвердити ownership domain
ufw allow 80/tcp

# Отримуємо certificate
# --standalone означає, що Certbot підніме тимчасовий HTTP server
certbot certonly --standalone -d turn.yourdomain.com

# Закриваємо port 80 — він більше не потрібен
ufw delete allow 80/tcp
```

Після успішного отримання certificates будуть тут:

```
/etc/letsencrypt/live/turn.yourdomain.com/
├── fullchain.pem    ← Certificate chain (використовуємо в config)
└── privkey.pem      ← Private key certificate
```

---

## Крок 5. Встановлення Coturn

> **Навіщо apt?** Встановлення з Ubuntu repository гарантує, що package пройшов перевірку й буде автоматично оновлюватися через `apt upgrade`.

```bash
# Встановлюємо coturn
apt install -y coturn

# Перевіряємо version
turnserver -version

# Увімкнути autostart daemon під час system startup
# За замовчуванням він вимкнений — потрібно явно ввімкнути
systemctl enable coturn
```

---

## Крок 6. Конфігурація Coturn

> **Навіщо такий config?** Кожна option має значення для security і performance. Розберемо ключові blocks.

```bash
# Робимо backup оригінального config
cp /etc/turnserver.conf /etc/turnserver.conf.bak

# Створюємо новий config
nano /etc/turnserver.conf
```

Вставте й налаштуйте таку configuration:

```ini
# ─────────────────────────────────────────
# NETWORK SETTINGS
# ─────────────────────────────────────────

# Port для незашифрованих STUN/TURN connections
listening-port=3478

# Port для TLS connections
tls-listening-port=5349

# Слухаємо на всіх network interfaces (IPv4 і IPv6)
listening-ip=0.0.0.0
listening-ip=::

# IP address для relay (ретрансляції traffic) — тільки IPv4
relay-ip=YOUR_V4_IP

# External IP addresses server — вказуємо обидва (IPv4 і IPv6)
# Coturn повідомляє їх clients як addresses для relay connections
# Для Hetzner public і external IP збігаються
external-ip=YOUR_V4_IP
external-ip=YOUR_V6_IP

# ─────────────────────────────────────────
# DOMAIN
# ─────────────────────────────────────────

# Realm використовується під час authentication
# Має збігатися з domain certificate
realm=turn.itvibe.party
server-name=turn.itvibe.party

# ─────────────────────────────────────────
# TLS CERTIFICATES
# ─────────────────────────────────────────

cert=/etc/letsencrypt/live/turn.itvibe.party/fullchain.pem
pkey=/etc/letsencrypt/live/turn.itvibe.party/privkey.pem

# Список дозволених ciphers — тільки сучасні й безпечні
cipher-list="ECDHE-RSA-AES256-GCM-SHA512:DHE-RSA-AES256-GCM-SHA512:ECDHE-RSA-AES256-GCM-SHA384"

# ─────────────────────────────────────────
# AUTHENTICATION
# ─────────────────────────────────────────

# Використовуємо механізм temporary tokens на основі HMAC
# Це найкращий варіант для WebRTC — tokens автоматично expire
use-auth-secret

# Secret key для генерації tokens
# ЗАМІНІТЬ на випадковий рядок: openssl rand -hex 32
static-auth-secret=REPLACE_WITH_YOUR_SECRET_KEY_FROM_OPENSSL

# Додає fingerprint у STUN messages для захисту від spoofing
fingerprint

# ─────────────────────────────────────────
# MEDIA PORT RANGE
# ─────────────────────────────────────────

# Має збігатися з firewall rules
min-port=49152
max-port=65535

# ─────────────────────────────────────────
# SECURITY
# ─────────────────────────────────────────

# Забороняємо relay до loopback addresses (127.x.x.x)
# Захист від атак на internal services
no-loopback-peers

# Забороняємо relay до multicast addresses
no-multicast-peers

# Quota на одного user (кількість одночасних sessions)
user-quota=100

# Загальна quota всіх users
total-quota=1200

# ─────────────────────────────────────────
# LOGGING
# ─────────────────────────────────────────

log-file=/var/log/coturn/turn.log

# Не дублюємо logs у stdout — journald їх усе одно перехопить,
# що призвело б до подвійних записів у journalctl
no-stdout-log

# Розкоментуйте ТІЛЬКИ для debugging — у production генерує
# величезну кількість записів і сповільнює роботу
# verbose

# ─────────────────────────────────────────
# OTHER
# ─────────────────────────────────────────

# Вимикаємо CLI interface — не потрібен у production
no-cli

# PID file для керування process
pidfile=/var/run/turnserver.pid
```

### Генерація secret key

```bash
# Генеруємо cryptographically random key
openssl rand -hex 32

# Приклад output: a3f8c2d1e9b7654321fedcba0987654321abcdef0123456789abcdef01234567
# Скопіюйте result у static-auth-secret у config
```

---

## Крок 7. Керування користувачами та authentication

> **Механізм temporary tokens (рекомендовано):** Замість постійних passwords ваш backend генерує унікальний token для кожної session. Token автоматично expires, наприклад через 1 годину. Це робить систему значно безпечнішою: навіть якщо token перехоплять, він швидко стане недійсним.

### Як це працює

```
Client → запитує TURN credentials у вашого TypeScript API
TypeScript API → генерує username + password через HMAC-SHA1
TypeScript API → повертає credentials client
Client → використовує credentials для підключення до Coturn
Coturn → перевіряє HMAC signature з тим самим secret key
```

---

## Крок 8. Генерація TURN tokens на TypeScript backend

> **Навіщо TypeScript?** Typing захищає від помилок під час роботи з cryptography. Один неправильний byte — і authentication зламається.

### Встановлення dependencies

```bash
# У вашому TypeScript project
npm install crypto
# crypto вбудований у Node.js — додаткові packages не потрібні

# Для types
npm install -D @types/node
```

### Utility для генерації TURN credentials

Створіть файл `src/utils/turnCredentials.ts`:

```typescript
import { createHmac } from 'crypto';

interface TurnCredentials {
  urls: string[];
  username: string;
  credential: string;
  ttl: number;
}

interface TurnConfig {
  secret: string;
  host: string;
  ttlSeconds?: number;
}

/**
 * Генерує temporary TURN credentials за стандартом RFC 5389
 *
 * Algorithm:
 * 1. username = "<unix_timestamp_expiry>:<user_identifier>"
 * 2. credential = Base64(HMAC-SHA1(secret, username))
 *
 * Coturn перевіряє, що timestamp не expired і HMAC valid
 */
export function generateTurnCredentials(
  userId: string,
  config: TurnConfig
): TurnCredentials {
  const { secret, host, ttlSeconds = 3600 } = config;

  // Час expiration token у Unix timestamp
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;

  // Username містить expiration time — Coturn перевіряє його
  const username = `${expiresAt}:${userId}`;

  // HMAC-SHA1 від username з нашим secret
  const credential = createHmac('sha1', secret)
    .update(username)
    .digest('base64');

  return {
    urls: [
      `stun:${host}:3478`,           // STUN без TLS
      `turn:${host}:3478`,           // TURN без TLS (fallback)
      `turns:${host}:5349`,          // TURN з TLS (preferred)
    ],
    username,
    credential,
    ttl: ttlSeconds,
  };
}
```

### Environment variables

Створіть `.env`:

```env
TURN_SECRET=a3f8c2d1e9b7654321fedcba0987654321abcdef0123456789abcdef01234567
TURN_HOST=turn.yourdomain.com
TURN_TTL_SECONDS=3600
```

### Express.js route для отримання TURN credentials

Створіть `src/routes/turn.ts`:

```typescript
import { Router, Request, Response } from 'express';
import { generateTurnCredentials } from '../utils/turnCredentials';

const router = Router();

// Authentication middleware (ваш existing)
// router.use(authMiddleware);

/**
 * GET /api/turn/credentials
 *
 * Повертає temporary TURN credentials для WebRTC connection.
 * Викликається client перед ініціалізацією RTCPeerConnection.
 */
router.get('/credentials', (req: Request, res: Response) => {
  try {
    // Отримуємо user ID з вашої authentication system
    // Замініть на реальний userId з вашого auth middleware
    const userId = (req as any).user?.id ?? 'anonymous';

    const secret = process.env.TURN_SECRET;
    const host = process.env.TURN_HOST;

    if (!secret || !host) {
      return res.status(500).json({
        error: 'TURN server not configured',
      });
    }

    const ttlSeconds = parseInt(process.env.TURN_TTL_SECONDS ?? '3600', 10);

    const credentials = generateTurnCredentials(userId, {
      secret,
      host,
      ttlSeconds,
    });

    // Віддаємо client
    return res.json({
      iceServers: [
        {
          urls: credentials.urls,
          username: credentials.username,
          credential: credentials.credential,
        },
      ],
      ttl: credentials.ttl,
    });
  } catch (error) {
    console.error('Failed to generate TURN credentials:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
```

### Використання на client (TypeScript/JavaScript)

```typescript
// Запитуємо credentials у нашого API перед створенням connection
async function createPeerConnection(): Promise<RTCPeerConnection> {
  const response = await fetch('/api/turn/credentials', {
    headers: {
      Authorization: `Bearer ${yourAuthToken}`,
    },
  });

  if (!response.ok) {
    throw new Error('Failed to get TURN credentials');
  }

  const { iceServers } = await response.json();

  // Створюємо RTCPeerConnection з нашим TURN server
  const pc = new RTCPeerConnection({
    iceServers,
    // Примусово використовувати TURN (для testing)
    // iceTransportPolicy: 'relay',
  });

  return pc;
}
```

### Testing генерації tokens

Створіть `src/utils/turnCredentials.test.ts`:

```typescript
import { generateTurnCredentials } from './turnCredentials';

describe('generateTurnCredentials', () => {
  const config = {
    secret: 'test-secret-key',
    host: 'turn.example.com',
    ttlSeconds: 3600,
  };

  it('має генерувати username з timestamp', () => {
    const creds = generateTurnCredentials('user123', config);
    const [timestamp, userId] = creds.username.split(':');

    expect(userId).toBe('user123');
    expect(Number(timestamp)).toBeGreaterThan(Date.now() / 1000);
  });

  it('timestamp має бути в майбутньому', () => {
    const creds = generateTurnCredentials('user123', config);
    const [timestamp] = creds.username.split(':');
    const now = Math.floor(Date.now() / 1000);

    expect(Number(timestamp)).toBeGreaterThan(now);
    expect(Number(timestamp)).toBeLessThanOrEqual(now + 3600 + 5); // tolerance 5 sec
  });

  it('має генерувати непорожній credential', () => {
    const creds = generateTurnCredentials('user123', config);
    expect(creds.credential).toBeTruthy();
    expect(creds.credential.length).toBeGreaterThan(0);
  });
});
```

---

## Крок 9. Налаштування прав і запуск

> **Навіщо права?** Coturn працює від user `turnserver`, а не `root` — це principle of least privilege. Якщо service зламають, attacker отримає доступ тільки до файлів цього user.

```bash
# Встановлюємо utility для керування ACL (Access Control Lists)
apt install -y acl

# Даємо user turnserver право читати certificates
# Замість chown (зміни owner) використовуємо setfacl —
# він додає права конкретному user без зміни оригінальних прав
# -R  — recursively (усі files всередині directory)
# -m  — додати/змінити rule
# u:turnserver:r-x — user turnserver: read + execute (x потрібен для folders)
setfacl -R -m u:turnserver:r-x /etc/letsencrypt/live/
setfacl -R -m u:turnserver:r-x /etc/letsencrypt/archive/

# Перевіряємо, що права застосувалися коректно
getfacl /etc/letsencrypt/live/turn.yourdomain.com/fullchain.pem

# Створюємо directory для logs і передаємо права
mkdir -p /var/log/coturn
chown turnserver:turnserver /var/log/coturn

# Запускаємо coturn
systemctl start coturn

# Перевіряємо status (має бути "active (running)")
systemctl status coturn

# Стежимо за logs у real time
journalctl -u coturn -f

# Перевіряємо, що ports listen
ss -tlnup | grep turn
```

> 💡 **Чому `setfacl` краще за `chown`?** Під час certificate renewal Certbot створює нові files, і owner permissions скидаються. `setfacl` працює на рівні filesystem і застосовується до directory постійно — нові files у ній автоматично успадковують ACL rules.

---

## Крок 10. Авторотація SSL certificates

> **Навіщо?** Let's Encrypt certificates діють 90 днів. Certbot автоматично оновлює їх, але після renewal потрібно restart Coturn, щоб він підхопив нові files. Deploy hook — це script, який Certbot запускає сам після кожного успішного renewal.

```bash
# Створюємо deploy hook
nano /etc/letsencrypt/renewal-hooks/deploy/coturn-setup.sh
```

```bash
#!/bin/bash
# Цей script запускається автоматично Certbot після certificate renewal.
# Використовує setfacl замість chown — не змінює owner files,
# а лише додає read permission для user turnserver.

echo "$(date): Certificate renewed — updating ACL and restarting Coturn"

# Повторно застосовуємо ACL permissions до оновлених certificate files
setfacl -R -m u:turnserver:r-x /etc/letsencrypt/live/
setfacl -R -m u:turnserver:r-x /etc/letsencrypt/archive/

# Restart Coturn з новим certificate
systemctl restart coturn

echo "$(date): Coturn restarted successfully"
```

```bash
# Робимо script executable
chmod +x /etc/letsencrypt/renewal-hooks/deploy/coturn-setup.sh

# Тестуємо renewal process (без реального renewal)
certbot renew --dry-run
```

---

## Крок 11. Monitoring

### 11.1 Telegram notifications + auto-restart

> **Навіщо?** Миттєві notifications дозволяють реагувати на problems до того, як їх помітять users. Auto-restart мінімізує downtime.

```bash
# Створюємо monitoring script
nano /usr/local/bin/coturn-healthcheck.sh
```

```bash
#!/bin/bash

LOGFILE="/var/log/coturn/healthcheck.log"
TELEGRAM_BOT_TOKEN="YOUR_TELEGRAM_BOT_TOKEN"    # Отримайте у @BotFather
TELEGRAM_CHAT_ID="YOUR_TELEGRAM_CHAT_ID"        # Ваш chat_id

# Function для надсилання notification у Telegram
send_telegram() {
    local message="$1"
    curl -s -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
        -d chat_id="${TELEGRAM_CHAT_ID}" \
        -d text="${message}" \
        -d parse_mode="HTML" > /dev/null
}

# Перевірка роботи systemd service
check_service() {
    if ! systemctl is-active --quiet coturn; then
        echo "$(date): ❌ coturn DOWN — restarting..." >> "$LOGFILE"
        systemctl restart coturn
        sleep 3

        if systemctl is-active --quiet coturn; then
            send_telegram "✅ <b>COTURN</b> restarted on <code>$(hostname)</code>"
        else
            send_telegram "🔴 <b>COTURN</b> failed to start on <code>$(hostname)</code>! Manual intervention required!"
        fi
    fi
}

# Перевірка доступності STUN port
check_port() {
    if ! nc -z -w3 localhost 3478; then
        echo "$(date): ⚠️ Port 3478 is not responding!" >> "$LOGFILE"
        send_telegram "⚠️ <b>COTURN</b>: port 3478 is not responding on <code>$(hostname)</code>"
    fi
}

# Перевірка disk (logs можуть заповнити disk)
check_disk() {
    local usage
    usage=$(df -h /var/log | awk 'NR==2 {print $5}' | sed 's/%//')
    if [ "$usage" -gt 85 ]; then
        send_telegram "💾 <b>Disk is ${usage}% full</b> on <code>$(hostname)</code>"
    fi
}

check_service
check_port
check_disk
```

```bash
# Робимо executable
chmod +x /usr/local/bin/coturn-healthcheck.sh

# Додаємо в cron — запуск кожні 2 хвилини
crontab -e
```

```cron
# Monitor Coturn every 2 minutes
*/2 * * * * /usr/local/bin/coturn-healthcheck.sh
```

### 11.2 Налаштування Node Exporter для Prometheus

> **Навіщо?** Node Exporter збирає system metrics (CPU, RAM, network, disk) і віддає їх Prometheus у standard format. Це дозволяє будувати dashboards у Grafana.

```bash
# Завантажуємо Node Exporter
wget https://github.com/prometheus/node_exporter/releases/download/v1.7.0/node_exporter-1.7.0.linux-amd64.tar.gz

# Розпаковуємо
tar xf node_exporter-1.7.0.linux-amd64.tar.gz

# Копіюємо binary
cp node_exporter-1.7.0.linux-amd64/node_exporter /usr/local/bin/
chmod +x /usr/local/bin/node_exporter
rm -rf node_exporter-1.7.0.linux-amd64*

# Створюємо systemd service
cat > /etc/systemd/system/node_exporter.service << 'EOF'
[Unit]
Description=Node Exporter (Prometheus metrics)
After=network.target

[Service]
User=nobody
ExecStart=/usr/local/bin/node_exporter
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now node_exporter

# Дозволяємо доступ до metrics ТІЛЬКИ з вашого monitoring server
ufw allow from YOUR_MONITORING_SERVER_IP to any port 9100
```

Metrics доступні на: `http://YOUR_SERVER_IP:9100/metrics`

### 11.3 Аналіз logs

```bash
# Дивимося поточні active sessions
grep "session created" /var/log/coturn/turn.log | tail -50

# Monitor спроб неправильної authentication (можливий brute force)
grep "wrong password" /var/log/coturn/turn.log | \
    awk '{print $NF}' | sort | uniq -c | sort -rn | head -20

# Statistics connections за останню годину
grep "$(date '+%Y-%m-%d %H')" /var/log/coturn/turn.log | \
    grep "session created" | wc -l

# Налаштовуємо автоматичну log rotation
cat > /etc/logrotate.d/coturn << 'EOF'
/var/log/coturn/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    postrotate
        systemctl reload coturn 2>/dev/null || true
    endscript
}
EOF
```

---

## Крок 12. Перевірка роботи

> **Навіщо testing?** Після налаштування потрібно переконатися, що STUN і TURN працюють коректно — особливо authentication.

### Test через command line

```bash
# Встановлюємо utilities для testing
apt install -y stuntman-client coturn-utils

# STUN test (без authentication)
stunclient turn.yourdomain.com 3478

# TURN test з authentication
# Спочатку генеруємо credentials через наш TypeScript API
# або використовуємо turnadmin для static user:
turnadmin -a -u testuser -r turn.yourdomain.com -p TestPassword123

# Перевіряємо TURN connection
turnutils_uclient -T -u testuser -w TestPassword123 turn.yourdomain.com

# Видаляємо test user після перевірки
turnadmin -d -u testuser -r turn.yourdomain.com
```

### Test через browser (рекомендовано)

1. Відкрийте **[Trickle ICE](https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/)**
2. Натисніть "Add Server" і додайте:
   - URI: `turn:turn.yourdomain.com:3478`
   - Username: (з вашого API)
   - Password: (з вашого API)
3. Натисніть "Gather candidates"
4. Ви маєте побачити candidates типу `relay` — це означає, що TURN працює ✅

### Що має бути в output

```
✅ srflx — STUN працює (NAT traversal)
✅ relay — TURN працює (relay через server)
```

---

## 📁 Підсумкова структура файлів

```
Server:
├── /etc/turnserver.conf                          ← Main Coturn configuration
├── /etc/sysctl.d/60-coturn-tuning.conf           ← Network stack optimization
├── /var/log/coturn/turn.log                      ← Coturn logs
├── /etc/letsencrypt/live/turn.domain.com/        ← TLS certificates
├── /etc/letsencrypt/renewal-hooks/deploy/
│   └── coturn-setup.sh                           ← Deploy hook (setfacl + restart)
├── /usr/local/bin/coturn-healthcheck.sh          ← Monitoring script
└── /etc/logrotate.d/coturn                       ← Log rotation

TypeScript project:
├── src/
│   ├── utils/
│   │   ├── turnCredentials.ts              ← TURN token generation
│   │   └── turnCredentials.test.ts         ← Tests
│   └── routes/
│       └── turn.ts                         ← API route /api/turn/credentials
└── .env                                    ← TURN_SECRET, TURN_HOST, TURN_TTL_SECONDS
```

---

## 🔐 Security checklist

- [ ] SSH доступний тільки з вашого IP address
- [ ] Root login вимкнений у `/etc/ssh/sshd_config`
- [ ] Password login вимкнений (тільки keys)
- [ ] `static-auth-secret` — random string з `openssl rand -hex 32`
- [ ] Secret зберігається в `.env` і **не в Git repository** (додайте `.env` у `.gitignore`)
- [ ] Port 9100 (Node Exporter) закритий для public access
- [ ] Налаштована log rotation
- [ ] Налаштовані Telegram notifications
- [ ] Certificate оновлюється автоматично (`certbot renew --dry-run`)
- [ ] `no-loopback-peers` і `no-multicast-peers` увімкнені в config
- [ ] `no-stdout-log` увімкнений (немає дублювання в journald)
- [ ] `verbose` закоментований у production config
- [ ] Налаштований network stack tuning (`sysctl -p` застосувався без errors)
- [ ] DNS records додані для IPv4 (A) і IPv6 (AAAA)
- [ ] `setfacl` налаштований замість `chown` для доступу до certificates
- [ ] Deploy hook (`coturn-setup.sh`) executable і перевірений через `--dry-run`

---

## 🛠️ Корисні commands

```bash
# Service status
systemctl status coturn

# Restart
systemctl restart coturn

# Logs у real time
journalctl -u coturn -f

# Active connections
ss -tnup | grep 3478

# Configuration check без запуску
turnserver -c /etc/turnserver.conf --check-config
```
