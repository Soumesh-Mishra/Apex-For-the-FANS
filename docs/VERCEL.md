# Deploy APEX on Vercel

Import `Soumesh-Mishra/Apex-For-the-FANS` and keep Framework Preset **Other**, repository root, and the build/output settings from `vercel.json`. Node 24 is required. The build emits the responsive dashboard at `/`, `/index.html`, login, loading previews, installation support and public artwork. API routes use one Web-standard Vercel Function. No VM or Next.js migration is needed.

## Persistent features

Connect Supabase through [Vercel Marketplace](https://supabase.com/docs/guides/integrations/vercel-marketplace) using the custom prefix `APEX`. The prefixed connection avoids colliding with the current Neon variables. Set `APEX_DATABASE_PROVIDER=supabase` in Production after the data has been migrated to use Marketplace's `APEX_POSTGRES_URL`. For a manual connection, set the sensitive `APEX_SUPABASE_DATABASE_URL` to the Supabase transaction pooler URI. Without either selection, APEX uses its existing `DATABASE_URL` or `POSTGRES_URL`. Keep Preview and Development on independent data.

The adapter creates `public.apex_state` with row-level security and no client access policies. The backend connects as the application database owner and locks the single state row per transaction. Before a Neon-to-Supabase cutover, back up this table, pause existing writes, restore its current row into Supabase, verify the row and its access controls, and then enable the production override and redeploy. Creating an empty Supabase database alone will start with empty profiles, leagues, and community data.

Without a database, Personal Paddock stays in device mode and shared leagues explicitly report unavailable. There is no temporary-file or in-memory substitute for durable user data.

## Login and scheduling

The Vercel integration supplies `APEX_SUPABASE_URL` and `APEX_SUPABASE_PUBLISHABLE_KEY` with the `APEX` prefix. For a manual connection, use `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Set a random, sensitive `APEX_SESSION_SECRET` of at least 32 characters, or retain the existing one. Enable the Email provider and allow the deployed `/login` URL under Auth URL Configuration. Keep email confirmation enabled for account creation and configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for initial confirmations. Returning users sign in with their Gmail address and APEX password without an emailed code. New Supabase identities use their provider user ID. Existing OAuth or email-code profiles require an ownership-verified migration before they can share an account.

Set a random server-only `CRON_SECRET` (at least 32 characters). The authenticated `/api/cron/settle` endpoint performs league settlement; the included Hobby-compatible schedule runs daily at 03:00 UTC. Opening a league also refreshes its selected race through the existing API. There are no permanent server timers.

Set `PUBLIC_ORIGIN` to the exact production HTTPS origin when using a custom domain. Leave it unset for Vercel's initial domain: requests use their own HTTPS origin and retain existing same-origin mutation checks. The function strips client-supplied hosting identity headers.

For live timing, set `OPENF1_USERNAME` and `OPENF1_PASSWORD` as sensitive server-side environment variables on the APEX Vercel project. APEX exchanges them for an access token and renews it before expiry. An existing `OPENF1_ACCESS_TOKEN` still works when account credentials are absent. During active sessions, the visible dashboard requests updates about every five seconds and backs off on provider errors. Historical timing is available outside OpenF1's protected session window.

## Verify and maintain

Run `node scripts/build-vercel.mjs`, `node scripts/test-all.mjs`, and `node scripts/test-vercel.mjs`. For the real database integration checks, provide a disposable database as `TEST_DATABASE_URL`; those checks test cross-instance concurrent writes and rollback, then remove their own test record. Never run against an unrelated production database.

After deployment, verify `/`, `/api/calendar`, `/api/live-timing`, `/api/auth/config`, `/api/paddock`, `/api/predictions`, and all image assets. Confirm a guest league survives a fresh request/deployment after connecting storage. Configure database backups in the chosen provider, and verify restoration before inviting public users. GitHub pushes redeploy automatically when the repository connection is enabled.
