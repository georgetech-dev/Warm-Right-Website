import { createServiceClient, defaultCorsHeaders as corsHeaders, httpError, json } from '../_shared/security.ts';
import { mirrorCallbackToGeorgeTech } from '../_shared/georgetech-callbacks.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    if (req.method !== 'POST') throw httpError('Unsupported method.', 405);
    assertWebhookSecret(req);

    const body = await req.json();
    const parsed = parseCallbackPayload(body);
    if (!parsed.customer_phone) throw httpError('No caller phone number was found in the payload.', 400);

    const db = createServiceClient();
    const { data: activeMode } = await db
      .from('callback_modes')
      .select('id, accepts_new_requests')
      .eq('is_active', true)
      .maybeSingle();

    if (activeMode && activeMode.accepts_new_requests === false) {
      throw httpError('Callback queue is not currently accepting new requests.', 409);
    }

    const payload = {
      customer_name: parsed.customer_name || 'Phone line caller',
      customer_phone: parsed.customer_phone,
      customer_email: parsed.customer_email || '',
      preferred_time: 'asap',
      description: parsed.description || 'Callback requested from phone line.',
      source_page: parsed.source || 'phone-line',
      status: 'pending',
      queue_source: parsed.source || 'phone-line',
      normalized_phone: normalisePhone(parsed.customer_phone),
      is_mobile: looksMobile(parsed.customer_phone),
      callback_mode_id: activeMode?.id || null,
      raw_payload: body,
    };

    const { data: request, error } = await db
      .from('callback_requests')
      .insert(payload)
      .select('id, public_token')
      .single();

    if (error) throw error;
    mirrorCallbackToGeorgeTech({
      id: request.id,
      customer_name: payload.customer_name,
      customer_phone: payload.customer_phone,
      customer_email: payload.customer_email,
      preferred_time: payload.preferred_time,
      description: payload.description,
      source: payload.queue_source,
      source_reference: request.public_token,
      raw_payload: body,
    }).catch((error) => console.error('GeorgeTech callback mirror failed:', error));

    return json({
      ok: true,
      id: request.id,
      public_token: request.public_token,
      is_mobile: payload.is_mobile,
    });
  } catch (error) {
    console.error(error);
    return json({ error: error.message || 'Unexpected error.' }, error.status || 500);
  }
});

function assertWebhookSecret(req: Request) {
  const expected = Deno.env.get('CALLBACK_INTAKE_SECRET');
  if (!expected) return;
  const provided = req.headers.get('x-callback-secret') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (provided !== expected) throw httpError('Unauthorized callback intake request.', 401);
}

function parseCallbackPayload(body: Record<string, unknown>) {
  const text = flattenPayload(body);
  return {
    customer_name: pickString(body, ['customer_name', 'name', 'caller_name', 'from_name']),
    customer_phone: pickString(body, ['customer_phone', 'phone', 'phone_number', 'caller_phone', 'from', 'from_number']) || extractPhone(text),
    customer_email: pickString(body, ['customer_email', 'email', 'from_email']),
    description: pickString(body, ['description', 'message', 'subject']) || 'Callback requested from phone line.',
    source: pickString(body, ['source', 'queue_source']) || inferSource(text),
  };
}

function pickString(body: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === 'string' && value.trim()) return clean(value, 500);
  }
  return '';
}

function flattenPayload(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  return Object.values(value as Record<string, unknown>).map(flattenPayload).filter(Boolean).join('\n');
}

function extractPhone(text: string) {
  const match = text.match(/(?:\+44\s?|0)\d(?:[\s().-]?\d){8,12}/);
  return match ? clean(match[0], 60) : '';
}

function normalisePhone(value: string) {
  const compact = value.replace(/[^\d+]/g, '');
  if (compact.startsWith('0')) return `+44${compact.slice(1)}`;
  if (compact.startsWith('44')) return `+${compact}`;
  return compact;
}

function looksMobile(value: string) {
  const normalised = normalisePhone(value);
  return normalised.startsWith('+447') || /^07\d{9}$/.test(value.replace(/\D/g, ''));
}

function inferSource(text: string) {
  return /resend/i.test(text) ? 'resend' : 'phone-line';
}

function clean(value: unknown, max = 300) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}
