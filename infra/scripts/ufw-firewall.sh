#!/usr/bin/env bash
set -euo pipefail

# Ubuntu Server 24.04 LTS UFW Firewall Rules for DMeetly
ufw allow 22/tcp comment 'SSH'
ufw allow 80/tcp comment 'HTTP ACME & Redirect'
ufw allow 443/tcp comment 'HTTPS & WSS Reverse Proxy'
ufw allow 7881/tcp comment 'LiveKit WebRTC TCP Fallback'
ufw allow 3478/tcp comment 'TURN TCP'
ufw allow 3478/udp comment 'TURN UDP'
ufw allow 5349/tcp comment 'TURNS TLS'
ufw allow 49152:49999/udp comment 'Coturn Relay Media Ports'
ufw allow 50000:60000/udp comment 'LiveKit WebRTC RTP/UDP Media'
ufw default deny incoming
ufw default allow outgoing
ufw --force enable
ufw status verbose
