import { useConfig } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'

/**
 * The host's `routes.admin` and `routes.api`, and Next's `basePath`.
 *
 * @param endpointsPath the plugin's endpoint prefix under the API route, as the
 * server registered it. Without it, the default prefix under `routes.api`.
 */
export function useAdminRoutes(endpointsPath?: string) {
  const { config } = useConfig()
  const adminRoute = config?.routes?.admin ?? '/admin'
  const apiRoute = config?.routes?.api ?? '/api'

  /** A URL to `fetch`: Next does not add its `basePath` to those. */
  const fetchURL = (route: string, path: `/${string}` | '' = '') =>
    formatAdminURL({ apiRoute: route as `/${string}`, path })

  return {
    /** An admin page, for `next/link` and `usePathname`, which handle `basePath` themselves. */
    adminHref: (path: `/${string}` | '' = '') => formatAdminURL({ adminRoute, path }),
    apiURL: (path: `/${string}`) => fetchURL(apiRoute, path),
    endpoints: fetchURL(endpointsPath ?? `${apiRoute.replace(/\/+$/, '')}/admin-nav`),
  }
}
