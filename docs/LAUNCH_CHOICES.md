# Launch choices — proposal for the owner (2026-12-04)

The owner answered "your choice" for the deploy inputs. These are the choices I recommend. Anything that needs the owner's card, legal identity or a business price is marked **OWNER** — I cannot buy or invent those. Prices change; check them on the provider's page before buying.

## 1. Server (VPS) — recommendation
- **What:** one VPS, 4 vCPU, 8 GB RAM, 160 GB SSD, Ubuntu 24.04 LTS, region **Singapore** (closest good region to Bangladesh).
- **Providers that fit (pick one):** DigitalOcean, Vultr, Linode/Akamai or Hetzner (Singapore). All work with the runbook as written (`docs/DEPLOY_RUNBOOK.md`, Docker compose).
- **Add:** automatic weekly snapshots from the provider, plus the runbook's nightly database backup.
- **OWNER:** create the account with your card, buy the VPS, and give me the IP address and the root (or sudo) login. I then follow the runbook from step 1.

## 2. Domain
- `mechware.com.bd` stays at BTCL; point its nameservers to Cloudflare (already prepared: `felicity.ns.cloudflare.com`, `maleah.ns.cloudflare.com`).
- **OWNER:** ask the registrar to change the nameservers and confirm the domain is renewed.

## 3. Email sending (SMTP) — recommendation
- **Zoho Mail** (free plan works for a few mailboxes on your own domain) for `sales@` / `noreply@mechware.com.bd`, or **Brevo** (free plan, ~300 emails a day) for the website's automatic emails. Either gives the `SMTP_HOST / PORT / USER / PASSWORD` the runbook asks for.
- Add the provider's SPF, DKIM and DMARC records in Cloudflare (the provider shows them) so mails don't land in spam.
- **OWNER:** create the account (it needs to verify the domain and your identity) and give me the SMTP login.

## 4. Company facts on invoices
- BIN, TIN, trade licence, registered address, bank account (name, number, bank, branch, routing), signatory.
- **OWNER:** these are your legal facts; I can't make them up. They go only into the server settings (`prod.env`), never into the code.

## 5. Shipping prices — a starting proposal (OWNER must approve or change)
Enter these in the staff console, **Shipping → Zones**. Prices include VAT. This is only a starting point modelled on common Bangladesh courier rates for parcels; heavy items (motors, panels) should be quote-only.

| Zone | Covers | Up to 1 kg | Each extra kg | Free shipping from | Delivery |
|---|---|---|---|---|---|
| Dhaka city | Dhaka north + south city | ৳80 | ৳20 | ৳10,000 order | 1–2 days |
| Dhaka suburbs | Gazipur, Narayanganj, Savar, Keraniganj, Tongi | ৳120 | ৳25 | ৳15,000 order | 2–3 days |
| Chattogram city | Chattogram metro | ৳130 | ৳25 | ৳15,000 order | 2–3 days |
| Rest of Bangladesh | all other districts | ৳150 | ৳30 | ৳20,000 order | 3–5 days |
| Heavy / oversize | over 30 kg or longer than 1.2 m | quote only | — | — | by arrangement |

## 6. Things already done for launch
- Production and staging settings checked and fixed (bank transfer at checkout, Google sign-in on staging, picture host allow-list, contact lines).
- Full tests: 2237 unit + 1416 integration (Skipped 0), 41 website E2E scripts + the catalogue script 36/36.
- Runbook: `docs/DEPLOY_RUNBOOK.md`; settings template: `infra/docker/prod.env.example`.

## What happens after the owner answers
1. VPS login arrives → I install Docker, set up the firewall, deploy with the runbook, run migrations, create the first admin, and test the live site.
2. SMTP login arrives → test emails (order, quote, password reset).
3. Facts arrive → invoices go Live.
4. Shipping prices approved → I enter them and test a few orders.
