import type { AuthenticatedMedusaRequest, MedusaRequest, MedusaNextFunction, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { STAFF_ACCESS_MODULE } from "../modules/staff-access"
import type StaffAccessModuleService from "../modules/staff-access/service"
import { getStaffAccess } from "./access"
import { DEVELOPER_PERMISSION, DEVELOPER_ROUTE_PREFIXES, hasStaffPermission, normalizeAdminPath } from "./policy"

/** What a host grants a natively authenticated secret API key: the same fields a staff member holds. */
export type ApiKeyStaffAccess = { administrator: boolean; permissions: string[] }

export type AdminApiKeyPolicyService = {
  authorizeAdminRequest?(req: MedusaRequest, res: MedusaResponse): Promise<unknown> | unknown
  /**
   * Returns the key's staff access, or null to refuse (a response it already sent stands). The
   * request is then checked exactly as a staff member's, except that a key never manages keys,
   * staff, users or invites, never holds API and agent access and is never an owner.
   */
  resolveApiKeyAccess?(req: MedusaRequest, res: MedusaResponse): Promise<ApiKeyStaffAccess | null> | ApiKeyStaffAccess | null
}

const API_KEY_DENIED_PREFIXES = ["/admin/staff-access", "/admin/users", "/admin/invites"]
// Reads the dashboard's shell makes on every page, Profile included, each admitted only with exactly
// the query the dashboard sends. The settings shell re-mounts whenever one of them is refused and asks
// again, so a refused shell read leaves the page blank in a request loop. None returns business data:
// the module and search-index lists are configuration, announcements come from Medusa, and the
// notifications read carries one timestamp. Routes newer than the core inventory are listed here too.
const SHELL_READS = new Map<string, Record<string, string>>([
  ["/admin/layouts/configurations", { limit: "1", fields: "id" }],
  ["/admin/layouts/topbar/configuration", {}],
  ["/admin/layouts/settings.sidebar/configuration", {}],
  ["/admin/layouts/profile.details/configuration", {}],
  ["/admin/modules", {}],
  ["/admin/search-indexes", {}],
  ["/admin/cloud/announcements", {}],
  ["/admin/notifications", { limit: "1", offset: "0", fields: "created_at" }],
])

const isProfileShellRead = (req: MedusaRequest, path: string) => {
  if (!["GET", "HEAD"].includes(req.method)) return false
  const allowed = SHELL_READS.get(path)
  if (!allowed) return false
  const query = req.query as Record<string, unknown>
  const keys = Object.keys(query)
  return keys.length === Object.keys(allowed).length && keys.every((key) => query[key] === allowed[key])
}

export async function enforceStaffAccess(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const deny = (missingPermission?: string) => {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "You do not have permission to perform this action. Ask an administrator to update your staff permissions.",
      missingPermission ? `missing_staff_permission:${missingPermission}` : undefined,
    )
  }
  const path = normalizeAdminPath(req.originalUrl)
  if (!path) return deny()
  const authentication = (req as AuthenticatedMedusaRequest).auth_context
  if (authentication?.actor_type === "api-key" && authentication.actor_id) {
    res.setHeader("Cache-Control", "no-store")
    const staffAccessService = req.scope.resolve<StaffAccessModuleService>(STAFF_ACCESS_MODULE)
    const policyServiceName = staffAccessService.getOptions().api_key_policy_service
    if (!policyServiceName) return deny()
    const policyService = req.scope.resolve<AdminApiKeyPolicyService>(policyServiceName)
    if (!policyService.resolveApiKeyAccess) {
      if (await policyService.authorizeAdminRequest?.(req, res) !== true) {
        if (res.headersSent) return
        return deny()
      }
      return next()
    }
    const keyAccess = await policyService.resolveApiKeyAccess(req, res)
    if (!keyAccess) {
      if (res.headersSent) return
      return deny()
    }
    if (API_KEY_DENIED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return deny()
    return authorize({
      user_id: authentication.actor_id,
      owner: false,
      administrator: keyAccess.administrator === true,
      disabled: false,
      permissions: keyAccess.permissions.filter((permission) => permission !== DEVELOPER_PERMISSION),
      version: 0,
    }, path)
  }
  if (path === "/admin/invites/accept" && req.method === "POST") return next()
  if (path === "/admin/feature-flags" && ["GET", "HEAD"].includes(req.method) && Object.keys(req.query).length === 0) return next()
  if (authentication?.actor_type !== "user" || !authentication.actor_id) return deny()
  res.setHeader("Cache-Control", "no-store")
  return authorize(await getStaffAccess(req.scope, authentication.actor_id), path)

  // Body left at its upstream indentation so upstream changes to these checks still apply.
  async function authorize(access: Awaited<ReturnType<typeof getStaffAccess>>, path: string) {
  if (access.disabled) return deny()
  const service = req.scope.resolve<StaffAccessModuleService>(STAFF_ACCESS_MODULE)
  // The user's own route and every route under it: core's `/admin/users/:id/reset-password` (2.20)
  // returns a working reset token for the user it names.
  const userRoute = req.originalUrl.split("?")[0].match(/^\/admin\/users\/([^/]+)(?:\/.*)?$/i)
  if (userRoute && !["GET", "HEAD"].includes(req.method) && service.isOwner(userRoute[1])) return deny()
  // Running a workflow by name takes any input, including another actor's id, so it stays an owner's.
  if (/^\/admin\/workflows-executions\/[^/]+\/(run|steps\/success|steps\/failure)$/.test(path) && !access.owner) {
    return deny()
  }
  const developerRoute = DEVELOPER_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
    service.getPolicy().requiredStaffPermission(path, req.method) === DEVELOPER_PERMISSION
  if (developerRoute) return hasStaffPermission(access, DEVELOPER_PERMISSION) ? next() : deny(DEVELOPER_PERMISSION)
  if (access.administrator) return next()
  if (path === "/admin/stores" && ["GET", "HEAD"].includes(req.method)) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: stores } = await query.graph({
      entity: "store",
      fields: ["id", "name", "supported_currencies.*", "default_sales_channel_id", "default_region_id", "default_location_id"],
      pagination: { take: 1 },
    })
    res.json({ stores, count: stores.length, offset: 0, limit: 1 })
    return
  }
  if (["GET", "HEAD"].includes(req.method) &&
    ["/admin/users/me", "/admin/plugins", "/admin/staff-access/me"].includes(path)) {
    if (req.query.fields !== undefined) return deny()
    return next()
  }
  if (authentication.actor_type === "user" && isProfileShellRead(req, path)) return next()
  const policy = service.getPolicy()
  const permission = policy.requiredStaffPermission(path, req.method)
  if (!permission) return deny()
  if (permission === "upload") {
    if (!hasStaffPermission(access, "catalog.manage") && !hasStaffPermission(access, "content.manage")) return deny()
    return next()
  }
  if (permission === "reference") {
    if (!access.permissions.some((grant) => /\.(read|manage)$/.test(grant))) return deny()
  } else if (!hasStaffPermission(access, permission)) return deny(permission)
  if (permission.startsWith("fulfillment.") && !hasStaffPermission(access, "orders.read")) return deny("orders.read")
  if (!policy.staffFieldsAllowed(req.query.fields, access, permission)) return deny()
  return next()
  }
}
