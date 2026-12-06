# Changelog

## 0.1.0-lola.3

- Add an **API and agent access** permission (`developer.manage`) for API keys, workflow executions and any host route mapped to it. Administrator does not imply it; owners always hold it; only an owner or a holder can give or remove it. It replaces the owner-only rule on `/admin/workflows-executions*`.
- Protect an owner from writes to every route under `/admin/users/:id`, not only the user route itself. Medusa 2.20 added `POST /admin/users/:id/reset-password`, which returns a reset token, so an administrator could take over an owner's account.
- Add an opt-in application policy hook for natively authenticated Admin secret API keys. The default remains deny-all.

## 0.1.0

Initial public release. Extracted from a production Medusa 2.19 store.
