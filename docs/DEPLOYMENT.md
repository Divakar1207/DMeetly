# DMeetly — Ubuntu Server 24.04 LTS Production Deployment Guide

## 1. Prerequisites
- Ubuntu Server 24.04 LTS (minimum 4 vCPU, 8 GB RAM, 50+ GB SSD for Egress + MinIO recordings)
- Registered domain name (`<YOUR_DOMAIN_NAME>`) with DNS `A` record pointing to `<YOUR_PUBLIC_IPV4>`
- Docker Engine 27+ and Docker Compose v2 plugin

## 2. Firewall Configuration (UFW)
Run the included firewall setup script on the Ubuntu host:
```bash
sudo bash infra/scripts/ufw-firewall.sh
```
Opened ports:
- `80/tcp`, `443/tcp`: Nginx HTTPS & WSS reverse proxy + Let's Encrypt ACME
- `7881/tcp`: LiveKit WebRTC TCP fallback
- `3478/tcp`, `3478/udp`, `5349/tcp`: Coturn TURN/TURNS signaling
- `49152:49999/udp`: Coturn relay media range
- `50000:60000/udp`: LiveKit WebRTC RTP/UDP media

## 3. Environment & Secrets Setup
```bash
cp .env.example .env
# Generate 64-char hex secrets with: openssl rand -hex 32
```
Update `<YOUR_DOMAIN_NAME>` and `<YOUR_PUBLIC_IPV4>` in:
- `.env`
- `infra/nginx/conf.d/meridian.conf`
- `infra/coturn/turnserver.conf`

## 4. TLS Certificate Provisioning (Certbot)
```bash
sudo apt-get update && sudo apt-get install -y certbot
sudo certbot certonly --standalone -d <YOUR_DOMAIN_NAME> --email <ADMIN_EMAIL> --agree-tos --non-interactive
```

## 5. Launch Self-Hosted Stack
```bash
docker compose --env-file .env -f infra/docker-compose.yml up -d --build
```
Verify service health:
```bash
docker compose -f infra/docker-compose.yml ps
curl -fsS https://<YOUR_DOMAIN_NAME>/api/v1/health
```

## 6. Backup & Restore Procedures
- **Backup PostgreSQL + MinIO**:
  ```bash
  sudo bash infra/scripts/backup.sh /var/backups/meridian-meet
  ```
- **Restore from Backup**:
  ```bash
  sudo bash infra/scripts/restore.sh /var/backups/meridian-meet/<TIMESTAMP>
  ```
