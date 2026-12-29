import type {ActiveAlertItem} from '@/app/api/notifications/active-alerts/route'
import {isNativeAndroidApp,syncNativeOrderAlarms} from './android-bridge'

export async function refreshAlerts(scope:'admin'|'kds',current:()=>boolean,sound:boolean){
  // The Android background service uses the same cookie jar as the WebView.
  try {
    const device = localStorage.getItem('dd-push-id') || ''
    if (/^[0-9a-f-]{36}$/i.test(device)) document.cookie='dd_alert_device='+device+'; Path=/; SameSite=Strict; Secure'
    else document.cookie='dd_alert_device=; Path=/; Max-Age=0; Secure'
  } catch { /* No device preferences in restricted storage mode. */ }
  const requestStarted=Date.now()
  const response=await fetch('/api/notifications/active-alerts?scope='+scope,{
    cache:'no-store',signal:AbortSignal.timeout(10000)
  })
  if(!response.ok)throw Error('Alert service unavailable')
  const result=await response.json()
  if(!result.ok||!result.complete||!result.config?.complete||!Array.isArray(result.alerts)||
    !Array.isArray(result.config.managedKinds))throw Error('Incomplete alert list')
  if(!current())return null
  const alerts:ActiveAlertItem[]=result.alerts
  if(isNativeAndroidApp()&&sound){
    if(!await syncNativeOrderAlarms(alerts,{...result.config,requestStarted}))throw Error('Alarm service unavailable')
  }else if(!isNativeAndroidApp()){
    navigator.serviceWorker?.controller?.postMessage({type:'verified-alerts',requestStarted,
      keys:alerts.map(a=>a.alertKey),kinds:result.config.managedKinds})
  }
  return {alerts,config:result.config,pendingCount:result.pendingCount??alerts.filter(a=>a.kind==='pending-admin').length,
    deliveryCount:result.deliveryCount??alerts.filter(a=>a.kind==='delivery-ready').length,repeatSec:Number(result.config.repeatSec)||30,escalateSec:Number(result.config.escalateSec)||60}
}

export function snoozeBrowser(keys:string[]){
  navigator.serviceWorker?.controller?.postMessage({type:'snooze',keys})
  try{localStorage.setItem('dd-snooze',JSON.stringify({keys,until:Date.now()+30000}))}catch{}
}
