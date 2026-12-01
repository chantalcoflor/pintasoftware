# Adding a role (e.g. Supervisor, Warehouse)

No code change is needed: roles and permissions are data.

1. IT → Roles → **Clone a role**: pick the closest role (e.g. Engineering for Warehouse,
   Employee for Supervisor), give the new key (`WAREHOUSE`) and label.
2. In the matrix, tick or untick permissions. The panel shows exactly what changes before you save;
   every save is in the audit log. Pinta refuses to give IT salary or payroll access.
3. IT → Users: change the people who should have the role (they're signed out and pick up the
   new permissions at their next sign-in).
4. Check by signing in as a test user of that role: the sidebar shows only what the role may open.

Deleting a role: move its users first; built-in roles can't be deleted.
