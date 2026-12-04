# Deployment & Operations Guide (`licensing-server/` & `admin-portal/`)

## 1. Environments
Maintain separate MongoDB Atlas databases, Razorpay keys (Test vs. Live), JWT secrets, and Ed25519 keypairs for:
- **Development** (`NODE_ENV=development`)
- **Staging** (`NODE_ENV=production`, staging Atlas DB + Razorpay Test Mode)
- **Production** (`NODE_ENV=production`, production Atlas M10+ replica set + Razorpay Live Mode)

## 2. Generate Signing Keys & Secrets
Inside `licensing-server/`:
```bash
npx tsx scripts/generate-signing-keys.ts ed25519-v1
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```
Copy `licensing-server/.env.example` to `licensing-server/.env` and populate `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `LICENSE_ACTIVE_KEY_ID`, `LICENSE_PRIVATE_KEY_PEM` (or `LICENSE_PRIVATE_KEY_PATH` with `0600` permissions outside the repo), and `RAZORPAY_*`.

## 3. Initial Plans & Super Admin Bootstrap
```bash
cd licensing-server
npm ci && npm run build
npx tsx scripts/create-admin.ts admin@yourdomain.com "StrongAdminPassword123!"
```
Starting `node dist/server.js` connects to MongoDB Atlas, builds indexes, and automatically seeds starter plans (`trial`, `basic`, `pro`, `business`) if absent.

## 4. Linux VPS Deployment (PM2 / systemd + Nginx HTTPS)

### Process Manager (`systemd` or `pm2`)
```bash
pm2 start dist/server.js --name bizinvoice-licensing --env production
pm2 save && pm2 startup
```

### Nginx Reverse Proxy with HTTPS (Let's Encrypt)
```nginx
server {
    listen 443 ssl http2;
    server_name licensing.yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/licensing.yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/licensing.yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:6000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Set `TRUST_PROXY=true` in `licensing-server/.env` when behind Nginx so `express-rate-limit` reads client IPs accurately.

### Razorpay Webhook Configuration
Register `https://licensing.yourdomain.com/api/payments/webhook` in the Razorpay Dashboard for events:
`subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.pending`, `subscription.halted`, `payment.captured`, `payment.failed`, `refund.processed`, `payment.dispute.created`, `payment.dispute.lost`.

## 5. Backups & Monitoring
- Enable **MongoDB Atlas Continuous Cloud Backup** (point-in-time snapshots) on `bizinvoice_licensing`.
- Poll `GET /api/health` (`database: "connected"`) from Uptime Kuma / Prometheus / systemd watchdog.
- Host `admin-portal/dist` over HTTPS behind IP allowlist / Cloudflare Access or VPN, pointing `VITE_LICENSING_API_URL` to `https://licensing.yourdomain.com/api`.

