type WarmRightCallback = {
  id?: string;
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  preferred_time?: string;
  description?: string;
  source?: string;
  source_reference?: string;
  raw_payload?: Record<string, unknown>;
};

function clean(value: unknown, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function callbackConfig() {
  const endpoint = Deno.env.get("GEORGETECH_CALLBACK_INTAKE_URL") ||
    "https://lgchqleltppfdgtpgsbj.supabase.co/functions/v1/callback-intake";
  const secret = Deno.env.get("GEORGETECH_CALLBACK_INTAKE_SECRET");
  const companyId = Deno.env.get("GEORGETECH_CALLBACK_COMPANY_ID") || Deno.env.get("SMS_PORTAL_COMPANY_ID");

  if (!endpoint || !secret || !companyId) return null;
  return { endpoint, secret, companyId };
}

export async function mirrorCallbackToGeorgeTech(callback: WarmRightCallback) {
  const config = callbackConfig();
  if (!config) {
    console.info("GeorgeTech callback mirror skipped: missing GEORGETECH callback secrets.");
    return;
  }

  const customerPhone = clean(callback.customer_phone, 60);
  if (!customerPhone) {
    console.info("GeorgeTech callback mirror skipped: missing customer phone.");
    return;
  }

  const body = {
    company_id: config.companyId,
    customer_name: clean(callback.customer_name, 120) || "Warm Right callback",
    customer_phone: customerPhone,
    customer_email: clean(callback.customer_email, 180),
    preferred_time: clean(callback.preferred_time, 80) || "asap",
    description: clean(callback.description, 1200) || "Callback requested.",
    source: clean(callback.source, 80) || "warm-right",
    source_reference: clean(callback.source_reference || callback.id, 180),
    warm_right_callback_id: callback.id || "",
    raw_payload: callback.raw_payload || {},
  };

  const response = await fetch(config.endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-callback-secret": config.secret,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`GeorgeTech callback mirror failed: ${response.status} ${text}`);
  }
}
