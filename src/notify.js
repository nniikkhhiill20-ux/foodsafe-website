// Email you when a kitchen registers interest, via Resend (free tier).
// Needs RESEND_API_KEY and LEAD_NOTIFY_EMAIL. LEAD_FROM_EMAIL is optional:
// without a verified domain, Resend's onboarding@resend.dev sender can only
// mail the address you signed up to Resend with.
const PLAN_NAMES = { kitchen: 'Kitchen plan', audit: 'Verified audit visit', chain: 'Chain / multi-outlet' };

async function notifyLead(lead) {
  const key = process.env.RESEND_API_KEY, to = process.env.LEAD_NOTIFY_EMAIL;
  if (!key || !to) { console.warn('[notify] email off: ' + (!key ? 'RESEND_API_KEY' : 'LEAD_NOTIFY_EMAIL') + ' is not set on this service'); return; }
  const from = process.env.LEAD_FROM_EMAIL || 'FoodSafe Pro <onboarding@resend.dev>';
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.contact);
  const text = [
    'New restaurant interest on FoodSafe Pro',
    '',
    'Name: ' + lead.name,
    'Restaurant / brand: ' + lead.outlet,
    'City: ' + (lead.city || 'not given'),
    'Outlets: ' + lead.outlets,
    'Interested in: ' + (PLAN_NAMES[lead.plan] || lead.plan),
    'Contact: ' + lead.contact,
    '',
    'All requests are also on your admin page.',
  ].join('\n');
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: to.split(',').map((s) => s.trim()).filter(Boolean),
        subject: 'Restaurant interest: ' + lead.outlet + (lead.city ? ' (' + lead.city + ')' : ''),
        text,
        ...(isEmail ? { reply_to: lead.contact } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await r.text()).slice(0, 300);
    if (!r.ok) console.error('[notify] Resend error', r.status, body);
    else console.log('[notify] pricing email accepted by Resend', body);
  } catch (e) { console.error('[notify] email failed:', e.message); }
}

// Generic sender used for other alerts (e.g. audit nominations).
async function sendAlert(subject, text) {
  const key = process.env.RESEND_API_KEY, to = process.env.LEAD_NOTIFY_EMAIL;
  if (!key || !to) { console.warn('[notify] email off: ' + (!key ? 'RESEND_API_KEY' : 'LEAD_NOTIFY_EMAIL') + ' is not set on this service'); return; }
  const from = process.env.LEAD_FROM_EMAIL || 'FoodSafe Pro <onboarding@resend.dev>';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: to.split(',').map((s) => s.trim()).filter(Boolean), subject, text }),
      signal: AbortSignal.timeout(10000),
    });
    const body = (await r.text()).slice(0, 300);
    if (!r.ok) console.error('[notify] Resend error', r.status, body);
    else console.log('[notify] alert email accepted by Resend', body);
  } catch (e) { console.error('[notify] email failed:', e.message); }
}

module.exports = { notifyLead, sendAlert };
