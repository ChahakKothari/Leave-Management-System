# Leave Management System


## Demo Video

Watch the project walkthrough on Loom: https://www.loom.com/share/54114da990d941d4ab195f8e7089ec25
## Overview

Leave Management System is a full-stack application for employee leave tracking and admin approval workflows. It includes authentication, leave requests, request review, leave balance tracking, dashboard analytics, search and filters, and request edit/delete actions.

## Setup

### Backend

1. Open the backend folder.
2. Make sure MongoDB is running locally.
3. Create a backend `.env` file if needed:

```env
MONGO_URI=mongodb://localhost:27017/leavedb
JWT_SECRET=your_secret_key
PORT=5000
ADMIN_EMAIL=admin@leaveflow.com
ADMIN_PASSWORD=admin123
ADMIN_NAME=Admin
```

4. Install dependencies and start the API:

```bash
cd backend/backend
npm install
npm run dev
```

### Frontend

1. Open the frontend folder.
2. Create a frontend `.env` file if needed:

```env
VITE_API_URL=http://localhost:5000/api
```

3. Install dependencies and start the app:

```bash
cd frontend
npm install
npm run dev
```

4. Open the Vite URL shown in the terminal, usually `http://localhost:5173`.

## Tech Stack

- React 19
- Vite
- Axios
- React Hot Toast
- Node.js
- Express
- MongoDB
- Mongoose
- JWT authentication

## Architecture

- The frontend is a Vite React app that talks to the backend through a shared API base URL.
- Authentication is handled with JWT tokens stored in localStorage and attached to requests through an Axios interceptor.
- Backend routes are split into `auth`, `leave`, and `dashboard` modules.
- The `auth` middleware verifies the token and loads the current user for protected routes.
- Leave requests are stored in MongoDB through the `Leave` and `User` models.
- The dashboard summary endpoint aggregates recent requests, pending queue items, type breakdowns, and monthly trend data.

## AI Usage

- GitHub Copilot was used to help draft, refine, and organize code and documentation during development.
- AI assistance was used for repetitive UI wiring, backend route shaping, and README formatting.
- Final behavior, validation, and repository structure were reviewed manually.

## Assumptions

- MongoDB is available locally unless `MONGO_URI` points to another instance.
- The seeded admin account is used for the first admin login unless overridden in `.env`.
- The frontend uses `http://localhost:5000/api` by default when `VITE_API_URL` is not set.
- Leave edit and delete actions are intended for the current user’s own requests, while admin review actions remain restricted to admins.

## API Overview

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/leave/apply`
- `PUT /api/leave/:id`
- `DELETE /api/leave/:id`
- `GET /api/leave/my`
- `GET /api/leave/all`
- `PUT /api/leave/:id/status`
- `GET /api/dashboard/summary`

## Demo Admin

The backend seeds an admin account automatically on startup.

- Email: `admin@leaveflow.com`
- Password: `admin123`
