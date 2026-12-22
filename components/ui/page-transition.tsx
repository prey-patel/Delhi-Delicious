import type {ReactNode} from 'react';

export default function PageTransition({children}:{children:ReactNode}) {
  return <div className="dd-page w-full flex-1 flex flex-col">{children}</div>
}
