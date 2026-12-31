import { useEffect, useState } from 'react';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

/** Route props over the boundary state; a router refresh reads them again. */
export function useRouteProps<Props>(read: () => Props): Props {
  const [props, setProps] = useState(read);
  useEffect(() => {
    const reread = (): void => setProps(read());
    window.addEventListener(ROUTE_REFRESH_EVENT, reread);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reread);
  }, [read]);
  return props;
}
