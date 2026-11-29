# FotoKreis

FotoKreis is a German-language photo and video sharing application with account registration, profiles, a community feed, privacy-aware posts, likes, and saved posts.

## Stack
- React + TypeScript + Vite
- Supabase Auth, Postgres, Row Level Security and Storage
- Responsive custom UI

## Run locally
1. Create a Supabase project at https://supabase.com.
2. Open the Supabase SQL Editor and run all of [supabase/schema.sql](supabase/schema.sql).
3. Copy `.env.example` to `.env` and fill in the project URL and anon/publishable key from Supabase project settings.
4. Install dependencies: `npm install`
5. Start: `npm run dev`

Never put a Supabase service-role key in the browser or commit secrets.

## Included functionality
- Email/password registration and login
- User profiles and profile editing
- Image and video upload (up to 100 MB)
- Public, friends-only and private post visibility enforced by database RLS
- Community feed, search, likes and saved posts
- Responsive desktop and mobile layout

## Deployment
Deploy the Vite app to a static host such as Vercel or Netlify. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build environment variables. Configure the Supabase Auth site URL and redirect URLs for your deployed domain.

## Important
The app intentionally does not ship with fake users or sample posts. Real accounts and content become available after connecting Supabase and running the schema.
