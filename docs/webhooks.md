# Lead webhooks

Your website or an automation tool can create leads in Dentalia CRM. Each source has its own address and signing
secret, so you can switch one off without touching the rest.

1. Open **Settings → Lead sources** as an owner or manager and create a source. The secret is shown once.
2. Send a signed `POST` to `/api/webhooks/leads/<source id>` for each lead.

## Request

```http
POST /api/webhooks/leads/0199a3f0-0000-7000-8000-000000000000
Content-Type: application/json
X-Dentalia-Timestamp: 1767225600
X-Dentalia-Signature: sha256=<hex>
```

```json
{
  "name": "Lucía Navarro",
  "phone": "600 000 123",
  "email": "lucia@example.com",
  "interest": "implants",
  "message": "Me gustaría pedir una primera visita.",
  "campaign": "implantes-valencia",
  "external_id": "form-8841"
}
```

| Field                                       | Notes                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `name`                                      | Required.                                                                                                  |
| `phone`, `email`                            | At least one of the two.                                                                                   |
| `interest`                                  | `checkup`, `implants`, `orthodontics`, `aesthetics`, `children`, `emergency`, `second_opinion` or `other`. |
| `message`                                   | Free text, shown in the app as written by the public.                                                      |
| `campaign`, `sub_source`, `gclid`, `fbclid` | Attribution.                                                                                               |
| `external_id`                               | Your id for the lead. A second lead with the same id is acknowledged and not created again.                |
| `locale`                                    | `es-ES` or `en`. The clinic's language if missing.                                                         |
| `marketing_consent`                         | `true` only if the person ticked an unticked box.                                                          |

The source of the lead (Google Ads, web form…) comes from the settings, never from the request.

## Signature

HMAC-SHA256 of `<timestamp>.<raw body>` with the source's secret, in hexadecimal. The timestamp is Unix time in seconds
and must be within five minutes of the server's clock. Sign the exact bytes you send.

```js
import { createHmac } from "node:crypto";

const body = JSON.stringify({ name: "Lucía Navarro", phone: "600 000 123", interest: "implants" });
const timestamp = Math.floor(Date.now() / 1000).toString();
const signature = createHmac("sha256", process.env.DENTALIA_SECRET)
  .update(`${timestamp}.${body}`)
  .digest("hex");

await fetch(`https://crm.example.com/api/webhooks/leads/${process.env.DENTALIA_SOURCE}`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Dentalia-Timestamp": timestamp,
    "X-Dentalia-Signature": `sha256=${signature}`,
  },
  body,
});
```

Sign on a server. A secret in the browser is not a secret.

## Answers

| Status | Meaning                                                                    |
| ------ | -------------------------------------------------------------------------- |
| `201`  | Created. The body has `leadId`.                                            |
| `200`  | A lead with this `external_id` was already here. Nothing was created.      |
| `400`  | The body is not valid JSON or a field is wrong. Do not retry.              |
| `401`  | Wrong signature, old timestamp, or a source that does not exist or is off. |
| `409`  | This exact request was already received.                                   |
| `413`  | More than 20 kB.                                                           |
| `429`  | More than 60 requests in a minute for this source. Retry later.            |

Meta and Google sign their webhooks in their own ways, so connect them through a small function or an automation tool
that adds this signature.
