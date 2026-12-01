# Pinta for IT

IT runs accounts, integrations and system health. IT never sees salaries or 201 contents.

- **Users**: create logins (the temporary password shows once), change roles (to or from Admin
  needs a second confirmation and alerts every Admin), unlock, reset passwords, sign someone out
  everywhere, deactivate. Turn on required 2FA per role.
- **Roles**: the permission matrix with a preview of every change; clone a role to make a new one.
  See [adding a role](../runbooks/adding-a-role.md).
- **Integrations**: website, WhatsApp, Messenger, Viber, e-mail and the optional assistant key.
  Credentials are stored encrypted and shown masked; test the website and e-mail connections;
  rotate the webhook secret ([rotating secrets](../runbooks/rotating-secrets.md)).
- **System health**: database, background jobs, queues, storage, last backup, server errors.
  Check weekly ([ops.md](../ops.md)).
- **Audit log**: filter by person, action, record and date; export CSV. Reads of sensitive data
  are highlighted.
- **Devices**: revoke a lost kiosk tablet.
- **Data privacy**: log RA 10173 requests; create exports (an employee's export goes only to HR and
  the employee); anonymize a customer.
- **Settings**: retention, the assistant on/off, and the assistant's question log.

![IT users](img/it-users.png)
