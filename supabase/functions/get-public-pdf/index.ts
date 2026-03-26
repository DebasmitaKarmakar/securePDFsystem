/**
 * Edge Function: get-public-pdf
 *
 * Called by unauthenticated visitors who arrive via a share link.
 * Uses the SERVICE_ROLE key (server-side only, never exposed to browser)
 * to generate a short-lived signed URL for the PDF.
 *
 * Request: POST { docId: string }
 * Response: { signedUrl: string, fileName: string, passwordHash: string|null }
 *
 * Deploy:
 *   supabase functions deploy get-public-pdf --no-verify-jwt
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { docId } = await req.json();

    if (!docId) {
      return new Response(
        JSON.stringify({ error: 'docId is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Use SERVICE_ROLE key — this bypasses RLS so we can generate signed URLs
    // for private storage. This key is ONLY available server-side in Edge Functions.
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } }
    );

    // Fetch document — no RLS filter needed here since we use service role
    const { data: doc, error: docError } = await supabaseAdmin
      .from('documents')
      .select('id, file_name, storage_path, password_hash, status, expiry_time')
      .eq('id', docId)
      .single();

    if (docError || !doc) {
      return new Response(
        JSON.stringify({ error: 'Document not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check document status
    if (doc.status && doc.status !== 'active') {
      return new Response(
        JSON.stringify({ error: 'This document is no longer available' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check expiry
    if (doc.expiry_time && new Date(doc.expiry_time) < new Date()) {
      return new Response(
        JSON.stringify({ error: 'This document link has expired' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Generate signed URL — 90 seconds, enough time for pdf.js to load it
    const { data: storageData, error: storageError } = await supabaseAdmin.storage
      .from('secure-docs')
      .createSignedUrl(doc.storage_path, 90);

    if (storageError || !storageData?.signedUrl) {
      console.error('Storage error:', storageError);
      return new Response(
        JSON.stringify({ error: 'Failed to generate secure access link' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Log the access
    await supabaseAdmin.from('access_logs').insert({
      document_id: doc.id,
      action: 'public_view',
      access_time: new Date().toISOString(),
      device_info: req.headers.get('user-agent') ?? 'unknown',
    });

    return new Response(
      JSON.stringify({
        signedUrl: storageData.signedUrl,
        fileName: doc.file_name,
        passwordHash: doc.password_hash,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (err) {
    console.error('Edge function error:', err);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
