# DMeetly – Self-Hosted Enterprise Video Conferencing Platform

<div align="center">
  <h2>DMeetly</h2>
  <p>A Self-Hosted Enterprise Video Conferencing Platform</p>
  <p>Real-time communication, collaboration, and secure meeting management.</p>
</div>

## 📌 Project Overview

DMeetly is a self-hosted enterprise video conferencing platform designed to provide secure, reliable, and scalable online communication.

The project was developed to explore how modern video conferencing applications work behind the scenes, covering frontend and backend development, real-time communication, media infrastructure, authentication, and meeting management.

DMeetly brings together modern web technologies and open-source tools to deliver an integrated virtual meeting experience.

## ✨ Key Features

- **Instant and Scheduled Meetings:** Create meetings instantly or schedule them for later using unique meeting codes.
- **Pre-Join Device Testing:** Test camera and microphone before entering a meeting.
- **Real-Time Communication:** Supports audio, video, and screen sharing.
- **Persistent Chat:** Exchange messages and access meeting chat history.
- **Waiting Room:** Allow hosts to control participant admission.
- **Host Moderation:** Manage participants, mute users, remove participants, and end meetings for everyone.
- **Meeting Recordings:** Store private recordings and access them through secure playback links.
- **Admin Dashboard:** Manage users, meetings, attendance, and audit logs.

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, Vite, Next.js |
| Backend | Node.js, Express.js, NestJS |
| Real-Time Communication | WebRTC, Socket.IO |
| Media Infrastructure | LiveKit SFU, Coturn |
| Database | PostgreSQL, Prisma ORM |
| Caching | Redis |
| Storage | MinIO |
| Infrastructure | Nginx, TLS |

## ⚙️ Technical Highlights

### 1. Hybrid Media Architecture
Uses WebRTC Mesh for peer-to-peer communication and LiveKit SFU for scalable group meetings.

### 2. Concurrent Participant Management
Implements a strict 10-participant meeting limit, validated through simultaneous join-request integration tests.

### 3. Secure Authentication
Implements rotating refresh tokens with token-family revocation to strengthen authentication security.

### 4. Data Security
Uses salted password hashing and private recording storage with time-limited signed playback links.

## 🎯 Project Objectives

- Understand real-time video and audio communication.
- Explore WebRTC and media server architecture.
- Develop secure authentication and authorization.
- Implement meeting and participant management.
- Work with multiple backend and frontend technologies.
- Understand scalable application infrastructure.

## 🚀 Learning Experience

Building DMeetly provided practical experience in full-stack development, real-time communication, system integration, and application security.

Working with WebRTC, participant concurrency, reconnect handling, authentication, and media infrastructure presented several engineering challenges.

The development process involved continuous implementation, debugging, testing, and improvement.

**Build → Break → Debug → Fix → Learn → Repeat.**

## 👨‍💻 Developer

Developed as a hands-on full-stack software engineering project to explore and implement modern video conferencing technologies.

## 🤝 Contributions

Suggestions, feedback, and collaboration are welcome. Feel free to explore the project and share ideas for improvements.

---

**DMeetly – Bringing people together through real-time technology.**

#ReactJS #NodeJS #WebRTC #LiveKit #SocketIO #PostgreSQL #FullStackDevelopment #VideoConferencing
