# Vascular Call

A mobile-friendly live call board for vascular surgery. It shows the current resident and attending, monthly pulmonary embolism coverage, Southfield/Novi ED coverage, and a recent schedule-change log.

## Local setup

1. Install Node.js 22 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and fill in the Neon database URL and private PIN values.
4. Run `npm run dev` and open `http://localhost:3000`.

## Private PINs

PINs are server-only environment variables and must never be committed to GitHub. A valid PIN identifies the person recorded in the change log:

- `ADMIN_PIN` — Call Office
- `MOHAMMED_PIN` — Mohammed Dairywala
- `ZACHARY_PIN` — Zachary Adkins, once he chooses a PIN

Add future identities in `configuredIdentities()` in `app/api/on-call/route.ts`, then add the matching secret only in Vercel project settings.

## Deploying with GitHub and Vercel

1. Create an empty GitHub repository and push this project to it.
2. In Vercel, open the existing `vascular-call` project and connect that GitHub repository under **Settings → Git**.
3. Keep `DATABASE_URL`, `ADMIN_PIN`, and personal PIN variables configured for Production in **Settings → Environment Variables**.
4. Vercel will automatically build and deploy every push to the production branch.

Before pushing, run:

```bash
npm run lint
npm run build
```

The `.gitignore` excludes local environment files, Vercel metadata, dependencies, and generated build output.
