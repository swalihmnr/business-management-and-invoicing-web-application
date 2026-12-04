/**
 * Google Apps Script — Free Gmail HTTPS Email Relay for BizInvoice Licensing Server
 *
 * Why: Render Free Tier blocks outbound SMTP ports (25, 465, 587), while HTTPS (443) works reliably.
 * Deploy this in https://script.google.com (logged in as swalimohd048@gmail.com):
 *   1. New Project -> paste this file
 *   2. Project Settings -> Script Properties -> Add:
 *        WEBHOOK_SECRET = <your strong random secret>
 *   3. Deploy -> New deployment -> Web app:
 *        Execute as: Me (swalimohd048@gmail.com)
 *        Who has access: Anyone
 *   4. Copy the Web app URL into Render Env:
 *        EMAIL_WEBHOOK_URL    = https://script.google.com/macros/s/.../exec
 *        EMAIL_WEBHOOK_SECRET = <same WEBHOOK_SECRET>
 */

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET') || '';
    if (!expectedSecret || data.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized' });
    }

    if (!data.to || !data.subject || (!data.html && !data.text)) {
      return jsonResponse({ ok: false, error: 'Missing required email fields' });
    }

    MailApp.sendEmail({
      to: String(data.to),
      subject: String(data.subject),
      htmlBody: String(data.html || ''),
      body: String(data.text || ''),
      name: 'BizInvoice Admin',
    });

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

