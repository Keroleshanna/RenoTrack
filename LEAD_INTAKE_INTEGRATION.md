# Connecting a Company Website to RenoTrack

For the developer of the company's website. It describes how a contact-form submission becomes a Lead in RenoTrack (`ARCHITECTURE_DECISIONS.md` **D118**, **D109**). Every host, key and address below is a placeholder.

> **The intake key must be configured in RenoTrack before the website is connected.** RenoTrack also accepts submissions without a key when none is configured. That exists so upgrades break nothing. It is **not** an acceptable state for a production website.

## How it works

```
Visitor's browser  →  website backend  →  RenoTrack API
```

The call is **server-to-server**. The browser never calls RenoTrack, so no CORS is configured and none is needed. The key must never reach the browser: not in JavaScript, HTML, a hidden field or a mobile app.

## Setup

1. Generate a random key, at least 32 printable ASCII characters without spaces. For example:

   ```
   openssl rand -hex 32
   ```

2. Set it in RenoTrack's API environment, then restart the API:

   ```
   LeadIntake__WebsiteKey=<the generated key>
   ```

3. Store the same key in the website's **server-side** secret configuration. Never commit it.

Use one key per RenoTrack deployment, so staging and production have different keys.

## The request

```
POST https://<renotrack-api-host>/api/v1/leads
Content-Type: application/json
X-RenoTrack-Intake-Key: <the key>
X-RenoTrack-Visitor-IP: <the visitor's IP address>

{
  "name": "…",
  "phone": "…",
  "email": "…",
  "address": "…",
  "notes": "…"
}
```

| Field | Required | Maximum |
|---|---|---|
| `name` | yes | 200 characters |
| `phone` | yes | 50 |
| `email` | no, but a valid address if given | 320 |
| `address` | no | 500 |
| `notes` | no | 2000 |

Call the `https://` address directly; do not rely on a redirect.

### The visitor's address

RenoTrack allows five submissions per ten minutes **per visitor** and uses this header to tell visitors apart.

- Send exactly **one** IPv4 or IPv6 address, not a list and without a port.
- Take it from your own server's connection, or from the CDN or proxy in front of your site if you have configured your server to trust it. **Never copy a header the visitor sent**: they could then pick their own address and avoid the limit.
- If it is missing or invalid, all visitors share one allowance and the sixth enquiry within ten minutes is refused.

RenoTrack believes this header only together with a valid key.

## The answers

| Status | Meaning | What the website does |
|---|---|---|
| `201` | The Lead was created. The body is empty. | Show the confirmation |
| `400` | A field is missing, invalid or too long (`errors` names the fields) | Show your own message at the field |
| `401` | The key is missing or wrong | Configuration fault: alert the operator and use the fallback |
| `429` | Too many submissions (`Retry-After` gives the seconds) | Ask the visitor to try later or to call |
| `5xx` | RenoTrack failed | Use the fallback |

Show the visitor your own text, never RenoTrack's response.

## Timeouts: never retry automatically

**Do not retry automatically after a timeout or a dropped connection.** The Lead may already have been created, and RenoTrack does not remove duplicates: a retry would create a second Lead and a second notification.

The API sends the notification email before it answers, so allow a generous timeout, such as 30 seconds. After a timeout, treat the enquiry as *possibly received* and use the fallback.

**The fallback is yours to choose.** Keep the enquiry somewhere a person will see it, for example in the mailbox the form uses today.

## What stays on the website

- Spam protection, such as a honeypot field.
- The privacy notice and any consent wording, which the company decides.
- Keeping the key, and visitors' personal data, out of the website's logs.

## Replacing the key

There is one key, with no overlap period. Change it in RenoTrack and on the website back to back. Submissions in between get `401` and go to the fallback. Replace the key at once if it may have leaked.

## Before going live

- [ ] `LeadIntake__WebsiteKey` is set in the production API, and the website holds the same value server-side.
- [ ] A request **without** the key gets `401`.
- [ ] A test enquiry from the real form gets `201`, appears in the Dashboard, and the notification email arrives.
- [ ] After six quick submissions from one connection the sixth gets `429`, while one from another connection (a phone on mobile data) still succeeds.
- [ ] No proxy or access log on either side records the `X-RenoTrack-Intake-Key` header.
