---


# 🏀 NBA Playoff Prediction App - Backend

Welcome to the **NBA Playoff Prediction App** backend repository! This is a **NestJS + PostgreSQL** API that handles user authentication, predictions, match results, and leaderboard calculations.

## 🚀 Features
- 🔑 **User Authentication** (JWT & Google OAuth)
- 📊 **Manage NBA Playoff Predictions**
- 🏆 **Automatic Scoring System** for bets
- 🏅 **Leaderboard Ranking**
- 🌍 **RESTful API with Swagger Documentation**
- 🛠️ **Database with PostgreSQL + TypeORM**
- 🐳 **Docker Support for Deployment**

---

## 🏗️ Tech Stack

- **Backend:** NestJS (TypeScript)
- **Database:** PostgreSQL
- **ORM:** TypeORM
- **Authentication:** JWT & Google OAuth
- **Deployment:** Docker + Nginx Reverse Proxy
- **API Docs:** Swagger

---

## 🚀 ECS deployment checklist — newly required settings

Merged from `feat/espn-nightly-results-webhook` and `feat/admin-tools-bulk-endpoints`.
Set these on ECS **before** deploying, or the new features will be off / rejected.

### Backend task definition (env vars / secrets)

| Variable | Required? | Notes |
|---|---|---|
| `VAPID_PUBLIC_KEY` | For Web Push | Generate once: `npx web-push generate-vapid-keys`. Must be set together with the next two (all-or-none; config validation fails otherwise). |
| `VAPID_PRIVATE_KEY` | For Web Push | Keep in Secrets Manager / SSM, never commit. |
| `VAPID_SUBJECT` | For Web Push | `mailto:you@domain.com` or an `https:` URL. |
| `INTERNAL_JOBS_API_KEY` | For the nightly webhook | Long random string. If empty, `POST /internal/jobs/nightly-results` always returns 401. |
| `FRONTEND_URL` | Already used | Make sure it is the production frontend origin (CORS + OAuth). |

Behaviour if missing:
- No VAPID keys → app starts fine; push notifications are simply not delivered and the Account "Notifications" option stays disabled.
- No `INTERNAL_JOBS_API_KEY` → webhook rejects every call with 401.

Note: `.env.stage.prod` currently has none of these. The `.env.stage.dev` VAPID pair is a local dev pair — generate a fresh pair for prod (or deliberately reuse it, but then the frontend key must match).

### Frontend task definition

| Variable | Notes |
|---|---|
| `VAPID_PUBLIC_KEY` | Must be the **same** public key as the backend's `VAPID_PUBLIC_KEY`. The container writes it into `config.js` on start (`envsubst`). Empty → push UI is hidden. |
| `VITE_BASE_URL`, `MAINTENANCE_MODE` | Unchanged. |

### Nightly results caller (scheduler / Lambda)

Whatever triggers the nightly job (the Lambda in `jobs/espn-result-update` builds the payload) must `POST` to
`<backend>/internal/jobs/nightly-results` with the header `X-API-Key: <INTERNAL_JOBS_API_KEY>`.
The JSON body limit was raised to 5 MB for this payload. Set the same key wherever the caller reads it.

### Database

- New tables `push_subscription`, `push_notification_event`, `push_delivery` (migration `1744600000000-push-notifications`; entities are also registered in `data-source.ts`, which runs with `synchronize: true`, so they are created on first start).
- Back up / snapshot the RDS instance before the first deploy.

### Deploy order

1. Set the env vars above on the backend task.
2. Deploy the **backend** first (the new admin hub and Account notifications call endpoints that only exist in this build).
3. Set `VAPID_PUBLIC_KEY` on the frontend task and deploy the **frontend**.
4. Smoke test: admin hub bulk import, Account → Notifications opt-in, and one `POST /internal/jobs/nightly-results` with the API key.
