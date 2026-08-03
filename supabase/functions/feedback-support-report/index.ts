import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  cleanText,
  createServiceClient,
  defaultCorsHeaders as corsHeaders,
  enforceRateLimit,
  httpError,
  json,
  readJson,
  requestIp,
} from '../_shared/security.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    if (req.method !== 'POST') throw httpError('Unsupported method.', 405);
    const body = await readJson(req);
    const db = createServiceClient();
    const problemCode = cleanText(body.problem_code, 80);
    if (!problemCode) throw httpError('Problem code is required.', 400);

    await enforceRateLimit({
      db,
      scope: 'feedback_support_report',
      identifier: requestIp(req) || problemCode,
      limit: 4,
      windowSeconds: 900,
    });

    await insertOutbox(db, {
      from_email: senderAddress(),
      to_email: 'support@georgetech.uk',
      subject: `Warm Right feedback form problem: ${problemCode}`,
      text_body: buildTextReport(body),
      html_body: buildHtmlReport(body),
      status: 'queued',
    });

    try { await triggerEmailOutbox(); }
    catch (triggerError) { console.error('Could not trigger email outbox workflow:', triggerError); }

    return json({ ok: true });
  } catch (error) {
    console.error(error);
    return json({ error: 'We could not send the support report automatically.', code: 'feedback_support_report_failed' }, error.status || 500);
  }
});

async function insertOutbox(db: ReturnType<typeof createClient>, row: Record<string, unknown>) {
  const { error } = await db.from('email_outbox').insert(row);
  if (error) throw error;
}

function buildTextReport(body: Record<string, unknown>) {
  return [
    'A customer could not submit the Warm Right feedback form.',
    '',
    `Problem code: ${cleanText(body.problem_code, 80)}`,
    `Issue: ${cleanText(body.issue_summary, 500) || 'Feedback submission failed.'}`,
    `Page: ${cleanText(body.page_url, 500) || 'Not provided'}`,
    `Browser: ${cleanText(body.user_agent, 500) || 'Not provided'}`,
    '',
    'Customer progress, including personal data because the customer chose to send this report:',
    formatObject(body.full_progress),
  ].join('\n');
}

function buildHtmlReport(body: Record<string, unknown>) {
  return `<!doctype html><html><body style="margin:0;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#10233f;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 12px;"><tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:720px;background:#fff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#123b75;color:#fff;padding:24px 28px;"><h1 style="margin:0;font-size:22px;">Feedback form problem</h1></td></tr>
        <tr><td style="padding:26px 28px;">
          <p><strong>Problem code:</strong> ${escapeHtml(cleanText(body.problem_code, 80))}</p>
          <p><strong>Issue:</strong> ${escapeHtml(cleanText(body.issue_summary, 500) || 'Feedback submission failed.')}</p>
          <p><strong>Page:</strong> ${escapeHtml(cleanText(body.page_url, 500) || 'Not provided')}</p>
          <p><strong>Browser:</strong> ${escapeHtml(cleanText(body.user_agent, 500) || 'Not provided')}</p>
          <h2 style="font-size:18px;margin:24px 0 10px;">Customer progress</h2>
          <p style="color:#607086;">This includes personal data because the customer chose to send this report.</p>
          <pre style="white-space:pre-wrap;background:#f8fbff;border:1px solid #dce5ef;border-radius:8px;padding:16px;">${escapeHtml(formatObject(body.full_progress))}</pre>
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
}

function formatObject(value: unknown) {
  try { return JSON.stringify(value || {}, null, 2).slice(0, 12000); }
  catch { return String(value || '').slice(0, 12000); }
}

async function triggerEmailOutbox() {
  const owner = Deno.env.get('GITHUB_OWNER');
  const repo = Deno.env.get('GITHUB_REPO');
  const token = Deno.env.get('GITHUB_TOKEN');
  if (!owner || !repo || !token) return;
  const workflow = Deno.env.get('GITHUB_EMAIL_WORKFLOW') || 'send-email-outbox.yml';
  const ref = Deno.env.get('GITHUB_BRANCH') || 'master';
  const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref }),
  });
  if (!response.ok) throw new Error(`Email workflow returned ${response.status}.`);
}

function senderAddress() {
  const value = Deno.env.get('SMTP_FROM') || 'support@georgetech.uk';
  const match = value.match(/<([^>]+)>/);
  return `${Deno.env.get('SMTP_FROM_NAME') || 'GeorgeTech Support'} <${(match?.[1] || value).trim()}>`;
}

function escapeHtml(value: unknown) {
  return String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
}
