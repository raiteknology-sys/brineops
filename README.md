# BrineOps — Powered by TETRA

> Multi-location brine inventory management platform for upstream oil & gas operations.

![BrineOps Dashboard](https://img.shields.io/badge/Stack-Node.js%20%7C%20SQLite%20%7C%20WebSocket-0078c8?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-b5c400?style=flat-square)

## Features

- **Real-time Tank Farm** — 66 tanks across 3 locations (AQ · PQ · MQ) with live WebSocket level updates
- **Blend Lab Calculator** — Optimal blend ratios, density targeting, margin & profit analysis
- **Order Management** — Full pipeline from quote → blending → delivery with status tracking
- **Customer Portal** — Self-service ordering for operators (sharable public URL)
- **Alert Center** — Threshold-based critical/warning alerts with acknowledge & resolve
- **Analytics** — Revenue by product grade and client, live from DB
- **Session Auth** — bcrypt + express-session, admin & operator roles

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js + Express |
| Database | SQLite via `better-sqlite3` |
| Real-time | WebSocket (`ws`) |
| Auth | `express-session` + `bcrypt` |
| Frontend | Vanilla HTML/CSS/JS |

## Quick Start

```bash
git clone https://github.com/raiteknology-sys/brineops.git
cd brineops
npm install
cp .env.example .env
npm start
# → http://localhost:3000
```

## Default Credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@brineops.com | brineops2024 |
| Operator | j.martinez@pioneer.com | operator123 |

## Project Structure

```
brineops/
├── server.js           # Express + WebSocket server
├── db.js               # SQLite schema, seed data, prepared statements
├── routes/
│   ├── auth.js         # Login / logout / session
│   ├── tanks.js        # Tank CRUD + measurement logging
│   ├── orders.js       # Order pipeline management
│   ├── alerts.js       # Alert acknowledge & resolve
│   ├── blend.js        # Blend job creation & progress
│   ├── portal.js       # Public customer portal API
│   └── analytics.js    # Revenue aggregations
├── public/
│   ├── index.html      # Full SPA shell with all pages & modals
│   ├── app.js          # Fetch-based API client + WebSocket
│   └── style.css       # Complete design system
├── .env.example
└── package.json
```

## API Endpoints

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/login` | Login |
| GET | `/api/tanks` | All tanks (filterable `?loc=AQ&type=storage`) |
| POST | `/api/tanks/:id/measurement` | Log a tank measurement |
| GET | `/api/orders` | All orders (filterable `?status=quote`) |
| POST | `/api/orders` | Create new order |
| PUT | `/api/orders/:id/status` | Update order status |
| GET | `/api/alerts` | Active alerts |
| POST | `/api/alerts/:id/resolve` | Resolve an alert |
| POST | `/api/blend/jobs` | Start a blend job |
| GET | `/api/portal/products` | Public product catalog |
| POST | `/api/portal/orders` | Customer self-service order |

## License

MIT
