'use client'

import {useEffect,useSyncExternalStore} from 'react'
import {deviceState,subscribeToPushAction,unsubscribeFromPushAction} from '@/app/admin/notifications/actions'

const key='dd-push-id'
type State='checking'|'off'|'blocked'|'unsupported'|'ready'|'configuration'|'error'|'offline'
let state:State='checking'
let busy=false
const listeners=new Set<()=>void>()
function watch(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
function publish(value:State){state=value;listeners.forEach(fn=>fn())}
export function useDeviceStatus(){return useSyncExternalStore(watch,()=>state,()=>'checking' as State)}

const supported=()=> 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
async function pushManager(){
  await navigator.serviceWorker.register('/sw.js')
  const reg=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(reject,10000))])
  return reg.pushManager
}
export async function syncPush(explicit=false){
  if(busy) return
  if(!navigator.onLine) return publish('offline')
  if(!supported()) return publish('unsupported')
  if(Notification.permission==='denied') return publish('blocked')
  const vapid=process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if(!vapid) return publish('configuration')
  busy=true
  try{
    if(explicit){
      publish('checking')
      if(await Notification.requestPermission()!=='granted') return publish('blocked')
    }
    if(Notification.permission!=='granted') return publish('off')
    const manager=await pushManager()
    let sub=await manager.getSubscription()
    const previous=localStorage.getItem(key)
    const result=await deviceState(sub?.endpoint||'',previous)
    if(result==='configuration') return publish(result)
    if(!explicit && result==='off') return publish('off')
    const bytes=Uint8Array.from(atob(vapid.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
    const existing=sub?.options.applicationServerKey
    const rotated=existing && new Uint8Array(existing).join()!==bytes.join()
    if(sub && (result==='repair' || rotated)){
      await sub.unsubscribe()
      sub=null
    }
    if(!sub) sub=await manager.subscribe({userVisibleOnly:true,applicationServerKey:bytes})
    if(result!=='ready'||!previous||rotated){
      const {endpoint,keys}=sub.toJSON()
      if(!endpoint||!keys) throw Error()
      const id=await subscribeToPushAction({endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}},previous,!explicit && !!previous)
      localStorage.setItem(key,id)
    }
    publish('ready')
  }catch{publish('error')}finally{busy=false}
}
export async function disablePush(){
  if(!supported()) return
  try{
    const reg=await navigator.serviceWorker.getRegistration()
    const sub=await reg?.pushManager.getSubscription()
    if(sub){
      try{if(!(await unsubscribeFromPushAction(sub.endpoint)).success) throw Error()}
      finally{await sub.unsubscribe()}
    }
    localStorage.removeItem(key)
    publish('off')
  }catch{publish('error')}
}
export function useAdminPushRegister(enabled=true){
  useEffect(()=>{
    if(!enabled) return
    const check=()=>{if(!document.hidden) void syncPush()}
    const offline=()=>publish('offline')
    check()
    window.addEventListener('online',check)
    window.addEventListener('offline',offline)
    document.addEventListener('visibilitychange',check)
    const timer=setInterval(check,120000)
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('online',check)
      window.removeEventListener('offline',offline)
      document.removeEventListener('visibilitychange',check)
    }
  },[enabled])
}
