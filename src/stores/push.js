/* global UAParser -- loaded by index.html */
import { API_URL } from '@/utils/config.js'
import api from '@/api/axios'

const SW_URL = '/service-worker.js'

export const PUSH_SUPPORT_MESSAGES = {
  'in-app': "Stai usando il browser interno di un'app (Instagram, TikTok, Facebook…): apri il sito in Chrome, Safari o Firefox per attivare le notifiche push.",
  'ios-install': 'Su iPhone e iPad le notifiche push funzionano solo dall\'app installata: in Safari tocca Condividi → "Aggiungi alla schermata Home", apri Fermi Notify dall\'icona nella Home e attiva qui le notifiche.',
  'ios-update': 'Per le notifiche push su iPhone e iPad serve iOS 16.4 o successivo: aggiorna il dispositivo e riprova.',
  unsupported: 'Questo browser non supporta le notifiche push. Usa una versione aggiornata di Chrome, Firefox, Edge o Safari.',
}

const DENIED_MESSAGE = "Le notifiche sono bloccate per questo sito. Sbloccale dalle impostazioni del sito (icona a sinistra dell'indirizzo, oppure Impostazioni → Notifiche) e riprova."

// 'ok' or why push can't work here (key of PUSH_SUPPORT_MESSAGES)
export function getPushSupport() {
  if (typeof window === 'undefined') return 'unsupported'
  const ua = navigator.userAgent || ''
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
  if (/FBAN|FBAV|Instagram|TikTok|musical_ly|BytedanceWebview|Line\//i.test(ua)) return 'in-app'
  if (isIOS && !standalone) return 'ios-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIOS ? 'ios-update' : 'unsupported'
  }
  return 'ok'
}

export function getPushPermission() {
  return typeof Notification === 'undefined' ? 'default' : Notification.permission
}

// Desktop browsers receive pushes only while running
export function isDesktopDevice() {
  if (typeof navigator === 'undefined') return false
  const mobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
  return !mobile && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

let syncing = null

// Keeps the backend in step with this browser's subscription (renewed endpoint, lost device_id).
// Single run shared by every caller. Resolves to the local subscription, null if there is none
// (or it can't notify), undefined if the check itself failed.
export function syncPushSubscription() {
  if (!syncing) {
    syncing = doSync()
      .catch((e) => {
        console.warn('[push] sync failed', e)
        return undefined
      })
      .finally(() => {
        syncing = null
      })
  }
  return syncing
}

async function doSync() {
  if (getPushSupport() !== 'ok' || getPushPermission() !== 'granted') return null
  const registration = await navigator.serviceWorker.getRegistration()
  const sub = await registration?.pushManager.getSubscription()
  if (!sub) return null
  if (!localStorage.getItem('token')) return sub

  const vapidKey = localStorage.getItem('vapidPublicKey')
  if (sub.endpoint !== localStorage.getItem('endpoint') || !localStorage.getItem('device_id')) {
    await registerOnBackend(sub, vapidKey)
  } else {
    // Backfill for a subscription made before the service worker handled renewals
    await saveForServiceWorker(sub.toJSON(), vapidKey)
  }
  return sub
}

export async function subscribeUser(enable) {
  if (!enable) return unsubscribeUser()

  const support = getPushSupport()
  if (support !== 'ok') throw new Error(PUSH_SUPPORT_MESSAGES[support])

  // Before any other await: Safari and Firefox only prompt inside the click
  const permission = await Notification.requestPermission()
  if (permission === 'denied') throw new Error(DENIED_MESSAGE)
  if (permission !== 'granted') throw new Error('Permesso per le notifiche non concesso: riprova e scegli "Consenti".')

  if (!localStorage.getItem('token')) throw new Error('Utente non autenticato.')

  // A running sync may still post the old endpoint
  await syncing

  const registration = await getActiveRegistration()
  const { key, bytes } = await fetchVapidKey()

  // Always a fresh subscription: the current one may be expired on the push service or tied to an old key
  const old = await registration.pushManager.getSubscription()
  if (old) await old.unsubscribe().catch(() => {})

  let subscription
  try {
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
  } catch (e) {
    console.error('[push] pushManager.subscribe failed', e)
    if (e?.name === 'NotAllowedError') throw new Error(DENIED_MESSAGE)
    if (e?.name === 'InvalidStateError') throw new Error('Il servizio delle notifiche non è ancora pronto: ricarica la pagina e riprova.')
    if (e?.name === 'AbortError') {
      throw new Error("Il servizio push del browser non risponde. Su Brave attiva \"Usa i servizi di Google per la messaggistica push\" (Impostazioni → Privacy e sicurezza); altrimenti controlla che estensioni o firewall non blocchino le notifiche e riprova.")
    }
    throw new Error(`Impossibile attivare le notifiche push (${e?.name || 'errore'}). Riprova più tardi.`)
  }

  try {
    await registerOnBackend(subscription, key)
  } catch (e) {
    console.error('[push] backend registration failed', e)
    // Browser and server stay consistent: nothing half-registered
    await subscription.unsubscribe().catch(() => {})
    throw new Error('Impossibile registrare il dispositivo. Controlla la connessione e riprova.')
  }

  return subscription
}

export async function unsubscribeUser() {
  let sub = null
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    sub = (await registration?.pushManager.getSubscription()) || null
  } catch (e) {
    console.warn('[push] could not read local subscription', e)
  }

  // Server first: if it fails, nothing changed and the toggle stays on
  const deviceId = localStorage.getItem('device_id')
  try {
    if (deviceId) {
      await api.delete(`/user/push/devices/${encodeURIComponent(deviceId)}`)
    } else if (sub) {
      await api.post('/user/push/unsubscribe', { endpoint: sub.endpoint }).catch((e) => {
        if (e?.response?.status !== 404) throw e
      })
    }
  } catch (e) {
    console.error('[push] backend unsubscribe failed', e)
    throw new Error('Impossibile disattivare le notifiche push. Controlla la connessione e riprova.')
  }

  if (sub) await sub.unsubscribe().catch((e) => console.warn('[push] local unsubscribe failed', e))
  localStorage.removeItem('endpoint')
  localStorage.removeItem('vapidPublicKey')
  await clearForServiceWorker()
  return true
}

async function getActiveRegistration() {
  try {
    await navigator.serviceWorker.register(SW_URL)
  } catch (e) {
    console.error('[push] service worker registration failed', e)
    throw new Error('Impossibile avviare il servizio delle notifiche. Ricarica la pagina e riprova.')
  }
  // subscribe() needs an active worker, not just a registration
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Il servizio delle notifiche non si è avviato: ricarica la pagina e riprova.')), 15000),
  )
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

async function fetchVapidKey() {
  let key = ''
  try {
    const r = await fetch(`${API_URL}/user/push/public-key`)
    if (r.ok) key = (await r.json()).key || ''
  } catch (e) {
    console.warn('[push] could not fetch VAPID key from backend', e)
  }
  if (!key) key = import.meta.env?.VITE_VAPID_PUBLIC_KEY || ''

  let bytes = null
  try {
    bytes = key ? urlBase64ToUint8Array(key) : null
  } catch {
    bytes = null
  }
  // Uncompressed P-256 public key: 65 bytes starting with 0x04
  if (!bytes || bytes.length !== 65 || bytes[0] !== 0x04) {
    console.error('[push] invalid or missing VAPID public key')
    throw new Error('Il server delle notifiche non è raggiungibile. Riprova più tardi.')
  }
  return { key, bytes }
}

async function registerOnBackend(subscription, vapidKey) {
  const json = subscription.toJSON()
  await api.post('/user/push/subscribe', {
    endpoint: json.endpoint,
    keys: json.keys,
    device_id: getDeviceId(),
    device_info: await describeDevice(),
  })
  localStorage.setItem('endpoint', json.endpoint)
  if (vapidKey) localStorage.setItem('vapidPublicKey', vapidKey)
  await saveForServiceWorker(json, vapidKey)
}

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const base64Safe = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64Safe)
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)))
}

function getDeviceId() {
  let id = localStorage.getItem('device_id')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('device_id', id)
  }
  return id
}

// e.g. "Pixel 8 · Android 15 · Chrome"
async function describeDevice() {
  const ua = navigator.userAgent || ''
  let device = ''
  let os = ''
  let osVersion = ''
  let browser = ''

  try {
    if (typeof UAParser === 'function') {
      const r = new UAParser().getResult()
      device = r.device?.model || ''
      os = r.os?.name || ''
      osVersion = r.os?.version || ''
      browser = r.browser?.name || ''
    }
  } catch (e) {
    console.warn('[push] UAParser failed', e)
  }

  if (!os) {
    let m
    if ((m = ua.match(/Windows NT ([0-9.]+)/i))) [os, osVersion] = ['Windows', m[1] === '10.0' ? '10' : m[1]]
    else if ((m = ua.match(/Android ([0-9.]+)/i))) [os, osVersion] = ['Android', m[1]]
    else if ((m = ua.match(/(?:iPhone OS|CPU OS) ([0-9_]+)/i))) [os, osVersion] = ['iOS', m[1].replace(/_/g, '.')]
    else if ((m = ua.match(/Mac OS X ([0-9_]+)/i))) [os, osVersion] = ['macOS', m[1].replace(/_/g, '.')]
    else if (/CrOS/i.test(ua)) os = 'ChromeOS'
    else if (/Linux/i.test(ua)) os = 'Linux'
  }
  if (!browser) {
    const found = [['Edge', /Edg\//], ['Opera', /OPR\//], ['Samsung Browser', /SamsungBrowser\//], ['Firefox', /Firefox\//], ['Chrome', /Chrome\//], ['Safari', /Safari\//]]
      .find(([, re]) => re.test(ua))
    browser = found ? found[0] : ''
  }

  // Reduced user agents hide the model ("K") and versions: ask Client Hints when available
  try {
    const hints = await navigator.userAgentData?.getHighEntropyValues(['model', 'platformVersion'])
    if (hints?.model) device = hints.model
    if (hints?.platformVersion && os === 'Android') osVersion = hints.platformVersion.split('.')[0]
    if (hints?.platformVersion && os === 'Windows') osVersion = parseInt(hints.platformVersion, 10) >= 13 ? '11' : '10'
  } catch {
    /* hints are optional */
  }
  if (device === 'K') device = ''

  const parts = [device, [os || 'Sistema sconosciuto', osVersion].filter(Boolean).join(' '), browser || 'Browser']
  return parts.filter(Boolean).join(' · ')
}

// What the service worker needs to report a renewed subscription (public/service-worker.js)
const IDB_NAME = 'fermi-notify-push'

function swStore(op, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('kv')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const store = db.transaction('kv', 'readwrite').objectStore('kv')
      const req = op === 'put' ? store.put(value, 'subscription') : store.delete('subscription')
      req.onsuccess = () => {
        db.close()
        resolve()
      }
      req.onerror = () => {
        db.close()
        reject(req.error)
      }
    }
  })
}

async function saveForServiceWorker(json, vapidKey) {
  try {
    await swStore('put', { apiUrl: API_URL, vapidKey: vapidKey || '', endpoint: json.endpoint, auth: json.keys?.auth || '' })
  } catch (e) {
    console.warn('[push] could not save subscription for the service worker', e)
  }
}

async function clearForServiceWorker() {
  try {
    await swStore('delete')
  } catch (e) {
    console.warn('[push] could not clear service worker data', e)
  }
}

// Update whether push notifications should be sent together with other channels (email/telegram)
// sendTogether: boolean
export async function setSendPushWithNotifications(sendTogether) {
  const token = localStorage.getItem('token')
  if (!token) throw new Error('Utente non autenticato.')
  const device_id = localStorage.getItem('device_id')
  if (!device_id) throw new Error('Device non identificato.')
  try {
    const resp = await api.post('/user/push/send-push-with-notifications', { send_push_with_notifications: !!sendTogether, device_id })
    return resp.data
  } catch (e) {
    console.error('[push] setSendPushWithNotifications error', e)
    throw e
  }
}

// Get all push devices for authenticated user
export async function getPushDevices() {
  try {
    const resp = await api.get('/user/push/devices')
    const json = resp.data
    if (!json.ok) throw new Error(json.error || 'Errore recupero dispositivi push')
    return json.devices || []
  } catch (e) {
    console.error('[push] getPushDevices error', e)
    throw e
  }
}

// Delete a specific push device by device_id
export async function deletePushDevice(deviceId) {
  if (!deviceId) throw new Error('deviceId mancante')
  try {
    const resp = await api.delete(`/user/push/devices/${encodeURIComponent(deviceId)}`)
    const json = resp.data
    if (!json.ok) throw new Error(json.error || 'Errore eliminazione dispositivo push')
    return json.deleted === true
  } catch (e) {
    console.error('[push] deletePushDevice error', e)
    throw e
  }
}

// Send a demo push notification to a specific device of the authenticated user
export async function sendTestPush(deviceId) {
  if (!deviceId) throw new Error('deviceId mancante')
  try {
    const resp = await api.post(`/user/push/devices/${encodeURIComponent(deviceId)}/test`)
    return resp.data
  } catch (e) {
    console.error('[push] sendTestPush error', e)
    const data = e?.response?.data || {}
    const err = new Error(data.error || 'Errore inviando la notifica di prova.')
    err.removed = data.removed === true
    throw err
  }
}

export async function updatePushDeviceInfo(deviceId, deviceInfo) {
  if (!deviceId) throw new Error('deviceId mancante')
  try {
    const resp = await api.post('/user/push/update-device-info', { device_id: deviceId, device_info: deviceInfo })
    const json = resp.data
    if (!json.ok) throw new Error(json.error || 'Errore aggiornamento info dispositivo push')
    return json.updated === true
  } catch (e) {
    console.error('[push] updatePushDeviceInfo error', e)
    throw e
  }
}

export default subscribeUser
