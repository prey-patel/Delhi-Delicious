import {loadDesk} from './actions'
import Desk from './desk'
import './work.css'
export const dynamic='force-dynamic'
export default async function Workforce(){return <Desk initial={await loadDesk()}/>}
