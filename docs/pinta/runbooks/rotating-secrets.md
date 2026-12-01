# Rotating secrets

Rotate when someone who knew a secret leaves, when one may have leaked, and once a year.

| Secret                                   | Where it lives                               | How to rotate                                                                                       | Effect                                                                                      |
| ---------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`                            | Host environment                             | New random value, redeploy                                                                          | Payslip re-auth proofs expire; sessions are unaffected (database sessions).                 |
| `CRON_SECRET`                            | Host environment + Vercel Cron / server cron | New value in both, redeploy                                                                         | Cron calls with the old value get 401.                                                      |
| `DATA_ENCRYPTION_KEY`                    | Host environment                             | See below                                                                                           | Government IDs, bank accounts, 2FA secrets and stored integration secrets are re-encrypted. |
| Website webhook secret                   | Pinta + website (`CRM_WEBHOOK_SECRET`)       | IT → Integrations → **Rotate webhook secret**, then paste it into the website's environment at once | Webhooks fail until both sides match; the 15-minute re-sync catches up.                     |
| Website API key                          | Website admin + Pinta (`WEBSITE_API_KEY`)    | Create a new key on the website, save it in IT → Integrations, revoke the old key                   | —                                                                                           |
| Meta / Viber tokens, SMTP/IMAP passwords | Provider + IT → Integrations                 | New token or app password at the provider, save in IT → Integrations, revoke the old one            | —                                                                                           |
| `ANTHROPIC_API_KEY` (optional assistant) | Anthropic Console + IT → Integrations        | New key, save, delete the old one                                                                   | —                                                                                           |

## Rotating `DATA_ENCRYPTION_KEY`

1. Take a backup ([ops.md](../ops.md)).
2. Generate a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
3. Dry run against production (from a trusted machine with the database URL):
   `OLD_DATA_ENCRYPTION_KEY=<current> NEW_DATA_ENCRYPTION_KEY=<new> npm run keys:rotate`
   It must report that every value decrypts with the old key.
4. Apply in a quiet hour: add `-- --apply`. It re-encrypts everything in one verified transaction.
5. Set `DATA_ENCRYPTION_KEY=<new>` in the host's environment and redeploy right away.
6. Check: Admin → an employee → reveal a government ID; IT → Integrations shows secrets as stored.
7. Keep the old key in the password manager until the next backup has been taken and restored.
