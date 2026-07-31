import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createServiceClient, defaultCorsHeaders as corsHeaders, httpError, json, requiredEnv } from '../_shared/security.ts';
import { mirrorCallbackToGeorgeTech } from '../_shared/georgetech-callbacks.ts';

type ResendReceivedEvent = {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    subject?: string;
    message_id?: string;
    created_at?: string;
  };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    if (req.method !== 'POST') throw httpError('Unsupported method.', 405);

    const rawPayload = await req.text();
    await verifyResendWebhook(req, rawPayload);

    const event = JSON.parse(rawPayload) as ResendReceivedEvent;
    if (event.type !== 'email.received') {
      return json({ ok: true, ignored: true, reason: 'Unhandled event type.' });
    }

    const emailId = event.data?.email_id;
    if (!emailId) throw httpError('Missing Resend received email id.', 400);

    const receivedEmail = await retrieveReceivedEmail(emailId);
    const parsed = parseCallbackEmail(event, receivedEmail);
    if (!parsed.customer_phone) {
      throw httpError('No phone number could be found in the received email.', 422);
    }

    const db = createServiceClient();
    const { data: existing } = await db
      .from('callback_requests')
      .select('id, public_token')
      .eq('resend_email_id', emailId)
      .maybeSingle();

    if (existing) return json({ ok: true, duplicate: true, id: existing.id, public_token: existing.public_token });

    const { data: activeMode } = await db
      .from('callback_modes')
      .select('id, accepts_new_requests')
      .eq('is_active', true)
      .maybeSingle();

    if (activeMode && activeMode.accepts_new_requests === false) {
      throw httpError('Callback queue is not currently accepting new requests.', 409);
    }

    const row = {
      customer_name: parsed.customer_name || 'Phone line caller',
      customer_phone: parsed.customer_phone,
      customer_email: '',
      preferred_time: 'asap',
      description: parsed.description,
      source_page: 'resend-email.received',
      status: 'pending',
      queue_source: 'resend',
      normalized_phone: normalisePhone(parsed.customer_phone),
      is_mobile: looksMobile(parsed.customer_phone),
      callback_mode_id: activeMode?.id || null,
      resend_email_id: emailId,
      resend_message_id: event.data?.message_id || receivedEmail.message_id || '',
      raw_payload: { event, received_email: receivedEmail },
    };

    const { data: request, error } = await db
      .from('callback_requests')
      .insert(row)
      .select('id, public_token')
      .single();

    if (error) throw error;
    mirrorCallbackToGeorgeTech({
      id: request.id,
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      customer_email: row.customer_email,
      preferred_time: row.preferred_time,
      description: row.description,
      source: row.queue_source,
      source_reference: emailId,
      raw_payload: row.raw_payload,
    }).catch((error) => console.error('GeorgeTech callback mirror failed:', error));
    await queueSmsForCallback(db, request.id, request.public_token, row.customer_phone, activeMode);
    return json({ ok: true, id: request.id, public_token: request.public_token, is_mobile: row.is_mobile });
  } catch (error) {
    console.error(error);
    return json({ error: error.message || 'Unexpected error.' }, error.status || 500);
  }
});

async function verifyResendWebhook(req: Request, rawPayload: string) {
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  if (!secret) return;

  const id = req.headers.get('svix-id');
  const timestamp = req.headers.get('svix-timestamp');
  const signature = req.headers.get('svix-signature');
  if (!id || !timestamp || !signature) throw httpError('Missing Resend webhook signature headers.', 401);

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) throw httpError('Invalid Resend webhook timestamp.', 401);
  if (Math.abs(Date.now() / 1000 - timestampSeconds) > 300) throw httpError('Resend webhook timestamp is outside the allowed window.', 401);

  const signedContent = `${id}.${timestamp}.${rawPayload}`;
  const key = await crypto.subtle.importKey(
    'raw',
    base64ToBytes(secret.replace(/^whsec_/, '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedContent));
  const expected = bytesToBase64(new Uint8Array(digest));
  const candidates = signature.split(' ').map(part => part.trim()).filter(Boolean);
  const ok = candidates.some(candidate => {
    const [, value] = candidate.split(',');
    return value && constantTimeEqual(value, expected);
  });
  if (!ok) throw httpError('Invalid Resend webhook signature.', 401);
}

async function queueSmsForCallback(
  warmDb: ReturnType<typeof createServiceClient>,
  callbackRequestId: string,
  publicToken: string,
  phoneNumber: string,
  activeMode: { id?: string; accepts_new_requests?: boolean } | null,
) {
  if (!looksMobile(phoneNumber)) {
    await updateSmsStatus(warmDb, callbackRequestId, 'skipped', null, 'Phone number does not look like a UK mobile number.');
    return;
  }

  try {
    const config = smsPortalConfig();
    if (!config) {
      await updateSmsStatus(warmDb, callbackRequestId, 'failed', null, 'SMS portal secrets are not configured.');
      return;
    }

    const { data: mode } = await warmDb
      .from('callback_modes')
      .select('sms_message_template')
      .eq('id', activeMode?.id || '')
      .maybeSingle();

    const message = buildSmsMessage(mode?.sms_message_template, publicToken);
    const smsDb = createClient(config.url, config.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await smsDb
      .from('sms_outbound_messages')
      .insert({
        company_id: config.companyId,
        profile_id: config.profileId,
        user_id: config.userId,
        phone_number: normalisePhone(phoneNumber),
        message,
        status: 'pending',
        status_detail: `Warm Right callback request ${callbackRequestId}`,
      })
      .select('id')
      .single();

    if (error) throw error;
    await updateSmsStatus(warmDb, callbackRequestId, 'queued', data.id, null);
  } catch (error) {
    await updateSmsStatus(warmDb, callbackRequestId, 'failed', null, error instanceof Error ? error.message : String(error));
  }
}

function smsPortalConfig() {
  const url = Deno.env.get('SMS_PORTAL_SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SMS_PORTAL_SERVICE_ROLE_KEY');
  const companyId = Deno.env.get('SMS_PORTAL_COMPANY_ID');
  const profileId = Deno.env.get('SMS_PORTAL_PROFILE_ID');
  const userId = Deno.env.get('SMS_PORTAL_USER_ID');
  if (!url || !serviceRoleKey || !companyId || !profileId || !userId) return null;
  return { url, serviceRoleKey, companyId, profileId, userId };
}

async function updateSmsStatus(
  warmDb: ReturnType<typeof createServiceClient>,
  id: string,
  smsStatus: 'queued' | 'failed' | 'skipped',
  smsOutboundId: string | null,
  smsError: string | null,
) {
  await warmDb
    .from('callback_requests')
    .update({
      sms_status: smsStatus,
      sms_outbound_id: smsOutboundId,
      sms_error: smsError ? clean(smsError, 500) : null,
      sms_queued_at: smsStatus === 'queued' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
}

function buildSmsMessage(template: string | undefined, publicToken: string) {
  const statusUrl = `${siteBaseUrl()}/callback?t=${encodeURIComponent(publicToken)}`;
  const fallback = 'Warm Right callback: track/cancel {{status_url}}';
  const configured = template || fallback;
  if (configured.includes('{{position}}') || configured.includes('{{estimate}}')) {
    return clean(fallback.replaceAll('{{status_url}}', statusUrl), 1600);
  }
  return clean(configured.replaceAll('{{status_url}}', statusUrl), 1600);
}

function siteBaseUrl() {
  const configured = Deno.env.get('SITE_BASE_URL') || 'https://warmright.uk';
  try {
    const url = new URL(configured);
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return 'https://warmright.uk';
  }
}

async function retrieveReceivedEmail(emailId: string) {
  const response = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: {
      Authorization: `Bearer ${requiredEnv('RESEND_API_KEY')}`,
      Accept: 'application/json',
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw httpError(data?.message || data?.error || `Resend returned ${response.status}.`, response.status);
  }
  return data as Record<string, unknown>;
}

function parseCallbackEmail(event: ResendReceivedEvent, email: Record<string, unknown>) {
  const text = stripHtml([
    event.data?.subject,
    email.subject,
    email.text,
    email.html,
    email.headers && typeof email.headers === 'object' ? Object.values(email.headers).join('\n') : '',
  ].filter(Boolean).join('\n'));

  const customerPhone = extractPhone(text);
  const subject = clean(event.data?.subject || email.subject || 'Callback requested', 180);
  return {
    customer_name: extractName(text) || displayName(String(email.from || event.data?.from || '')),
    customer_phone: customerPhone,
    description: clean(`Callback requested via Resend inbound email. Subject: ${subject}`, 900),
  };
}

function extractPhone(text: string) {
  const patterns = [
    /(?:\+44\s?|0044\s?|0)7(?:[\s().-]?\d){9}/,
    /(?:\+44\s?|0044\s?|0)(?:1|2|3|8)(?:[\s().-]?\d){8,11}/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return clean(match[0], 60);
  }
  return '';
}

function extractName(text: string) {
  const match = text.match(/(?:name|caller|customer)\s*[:=-]\s*([^\n\r,;]+)/i);
  return match ? clean(match[1], 120) : '';
}

function displayName(value: string) {
  const match = value.match(/^"?([^"<]+)"?\s*</);
  return match ? clean(match[1], 120) : '';
}

function stripHtml(value: string) {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalisePhone(value: string) {
  const compact = value.replace(/[^\d+]/g, '').replace(/^0044/, '+44');
  if (compact.startsWith('0')) return `+44${compact.slice(1)}`;
  if (compact.startsWith('44')) return `+${compact}`;
  return compact;
}

function looksMobile(value: string) {
  const normalised = normalisePhone(value);
  return normalised.startsWith('+447') || /^07\d{9}$/.test(value.replace(/\D/g, ''));
}

function clean(value: unknown, max = 300) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}
