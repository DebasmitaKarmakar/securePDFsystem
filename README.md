# SANJIB — Secure Document Vault

## Setup

1. Copy `.env.example` to `.env` and fill in your Supabase credentials.

2. Install dependencies:
   ```
   npm install
   ```

3. Deploy the Edge Function (required for public share links):
   ```
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase functions deploy get-public-pdf --no-verify-jwt
   ```
   > The `--no-verify-jwt` flag allows unauthenticated visitors to call this function.
   > The function itself validates the document before issuing a signed URL.

4. Run locally:
   ```
   npm run dev
   ```

## Bug Fixes Applied (this patch)

### 1. pdf.js Worker 404 / "Setting up fake worker" error
- **Root cause:** pdfjs-dist v5+ ships `pdf.worker.mjs` (ES module), not `pdf.worker.min.js`.
  The CDN URL used `.min.js` which returned 404, causing pdf.js to fall back to a slow
  in-thread "fake worker".
- **Fix:** Use `new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url)` so Vite
  bundles the worker as a local asset — no CDN dependency, always resolves correctly.
  Applied in both `App.tsx` and `SecureViewer.tsx`.

### 2. access_logs POST 403 (Forbidden)
- **Root cause 1 (schema mismatch):** The insert was sending `user_id + document_id +
  device_info` but the table also requires `action` (non-nullable in practice).
  The 403 was actually Supabase's RLS policy blocking the insert because the
  payload didn't satisfy the policy check.
- **Root cause 2 (blocking await):** `await supabase.from('access_logs').insert(...)`
  was inside the main try/catch, so a logging failure would surface as a visible
  error to the user and abort the viewer.
- **Fix:** Added `action: 'view'` and `access_time` fields to match the schema.
  Made the insert fire-and-forget with `.then(({ error }) => console.warn(...))` so
  a log failure never crashes the PDF viewer.

### 3. Public share link 403 on Storage signed URL
- **Root cause:** `createSignedUrl` from Supabase Storage requires an authenticated
  session. Unauthenticated visitors who arrive via `?share=<docId>` have no session,
  so every call returns 403 Forbidden.
- **Fix:** Created a Supabase Edge Function (`supabase/functions/get-public-pdf/index.ts`)
  that runs server-side with the SERVICE_ROLE key. The frontend calls this function;
  the function validates the document and returns a 90-second signed URL. The raw
  storage URL is never exposed.

## Supabase Storage: secure-docs bucket policies
Make sure these storage policies exist in your Supabase dashboard:

- **Bucket:** `secure-docs` — Private (NOT public)
- **INSERT policy:** Authenticated users can upload to their own folder:
  `(auth.uid()::text = (storage.foldername(name))[1])`
- **SELECT policy:** Owner can read their own files:
  `(auth.uid()::text = (storage.foldername(name))[1])`
- Public access is handled exclusively via the Edge Function's SERVICE_ROLE key.
