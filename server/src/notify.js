// Sends SMS (OTP) and email. In development with no provider keys, messages are printed to the console.
// To use another provider (MSG91, Brevo, SES...), change only the two marked functions below.
export function createNotifier(cfg, fetchFn = fetch) {
  const log = [];
  return {
    log, // tests read this
    async sms(to, text) {
      log.push({ type: 'sms', to, text });
      if (cfg.twilio.sid && cfg.twilio.token && cfg.twilio.from) {
        // CHANGE: swap this block to use MSG91 or another provider.
        const to164 = '+91' + to;
        const body = new URLSearchParams({ To: to164, Body: text });
        body.set(cfg.twilio.from.startsWith('MG') ? 'MessagingServiceSid' : 'From', cfg.twilio.from);
        const r = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${cfg.twilio.sid}/Messages.json`, {
          method: 'POST',
          headers: { Authorization: 'Basic ' + Buffer.from(`${cfg.twilio.sid}:${cfg.twilio.token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
        if (!r.ok) throw new Error('SMS provider error ' + r.status);
      } else if (!cfg.production) console.log(`[dev SMS to ${to}] ${text}`);
      else throw new Error('SMS provider is not configured');
    },
    async email(to, subject, html) {
      log.push({ type: 'email', to, subject, html });
      if (cfg.resendKey) {
        // CHANGE: swap this block to use another email provider.
        const r = await fetchFn('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + cfg.resendKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: cfg.emailFrom, to, subject, html }),
        });
        if (!r.ok) throw new Error('Email provider error ' + r.status);
      } else if (!cfg.production) console.log(`[dev email to ${to}] ${subject}\n${html.replace(/<[^>]+>/g, ' ')}`);
      else throw new Error('Email provider is not configured');
    },
  };
}
