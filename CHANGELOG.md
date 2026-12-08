# Changelog

## 0.1.0-lola.6

- Let signed-in staff load the dashboard shell's module, search-index, announcement and one-row notification reads. Medusa 2.20+ added them after the 2.19 inventory, so they were refused to everyone but administrators, and the settings shell (Profile included) re-mounted in a request loop instead of rendering.

## 0.1.0-lola.5

- Let signed-in staff load the Profile shell without granting access to other layout data.

## 0.1.0-lola.4

- A host's API-key policy may return staff access (`resolveApiKeyAccess`): the key is then checked exactly as a staff member, except that it never reaches staff, users, invites, API keys or workflow executions. `authorizeAdminRequest` still works.

## 0.1.0-lola.3

- Add an **API and agent access** permission (`developer.manage`) for API keys, workflow executions and any host route mapped to it. Administrator does not imply it; owners always hold it; only an owner or a holder can give or remove it. It lets holders see `/admin/workflows-executions*`; running a workflow or forcing a step (`/run`, `/steps/success`, `/steps/failure`) stays owner-only, because it takes any input, including another actor's id.
- The staff editor reads a disabled account's saved grants, so reactivating it no longer wipes them.
- Protect an owner from writes to every route under `/admin/users/:id`, not only the user route itself. Medusa 2.20 added `POST /admin/users/:id/reset-password`, which returns a reset token, so an administrator could take over an owner's account.
- Add an opt-in application policy hook for natively authenticated Admin secret API keys. The default remains deny-all.

## 0.1.0

Initial public release. Extracted from a production Medusa 2.19 store.
