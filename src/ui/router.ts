import { useEffect, useState } from 'react'

export type Route = '#/' | '#/self-test' | '#/diagnostics'

const ROUTES: readonly Route[] = ['#/', '#/self-test', '#/diagnostics']

function currentRoute(): Route {
  const hash = globalThis.location?.hash ?? '#/'
  return (ROUTES as readonly string[]).includes(hash) ? (hash as Route) : '#/'
}

/**
 * A hash router in twelve lines, instead of a routing dependency for three
 * screens.
 *
 * Hash rather than history: a Home Screen app has no address bar and no back
 * button, so in-app navigation has to work without one, and hash routes also
 * mean `vite preview` never needs an SPA fallback rule.
 */
export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(currentRoute)

  useEffect(() => {
    const onChange = () => setRoute(currentRoute())
    globalThis.addEventListener('hashchange', onChange)
    return () => globalThis.removeEventListener('hashchange', onChange)
  }, [])

  return [route, (r: Route) => { globalThis.location.hash = r }]
}
