<template>
  <div class="sub-section">
    <h2>
      <span class="material-symbols-outlined">settings</span>
      Impostazioni
    </h2>

    <div class="impostazioni-container">
      <!-- Notification Time -->
      <div
        class="invioNotificheContainer impostazioni-sect"
        id="orario"
        style="position: relative; padding-bottom: 10px">
        <p style="padding-bottom: 10px;" class="impostazioni-sect-title">
          <span class="material-symbols-outlined">schedule</span>
          Orario Daily Notification
        </p>

        <div class="notTime impostazioni-sect-content" style="margin: 10px 0">
          <div class="giorno">
            <label for="day">Giorno</label>
            <div class="flex-y-center">
              <select class="dashboard-select" v-model="notificationDay" :disabled="!isEditingTime">
                <option value="false">Alla mattina</option>
                <option value="true">Il giorno prima</option>
              </select>
            </div>
          </div>

          <div class="ora">
            <label>Ora</label>
            <div class="flex-y-center">
              <input
                type="text"
                ref="timepickerInput"
                id="timepicker"
                class="dashboard-input dashboard-time"
                :disabled="!isEditingTime"
                style="width: 75px" />
            </div>
          </div>

          <div class="dashboard-edit-btn-container">
            <div v-if="!isEditingTime && !isSavingTime" class="dashboard-toEdit-btns flex-y-center">
              <a class="btn text" @click="startEditTime">
                <span class="material-symbols-outlined">edit</span>
              </a>
            </div>
            <div v-else-if="isSavingTime" class="dashboard-toEdit-btns flex-y-center">
              <div class="submit-lds-grid">
                <div></div>
                <div></div>
                <div></div>
                <div></div>
                <div></div>
                <div></div>
                <div></div>
                <div></div>
                <div></div>
              </div>
            </div>
            <div v-else class="dashboard-editing-btns">
              <button class="btn text" @click="cancelEditTime">
                <span class="material-symbols-outlined">close</span>
              </button>
              <button class="btn text" @click="saveNotificationTime">
                <span class="material-symbols-outlined">check</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="invioNotificheContainer impostazioni-sect" id="canali">
        <p style="padding-bottom: 10px" class="impostazioni-sect-title">
          <span class="material-symbols-outlined">notifications</span>
          Notifiche push
        </p>
        <div class="impostazioni-sect-content">
          <div class="checkNot-container">
            <p style="font-size: 12px; color: var(--on-surface);">Per il corretto funzionamento delle notifiche push, se richiesto, imposta l'autorizzazione per ricevere le notifiche a "per sempre" nel popup, altrimenti verranno disattivate automaticamente.</p>
          </div>
          <p v-if="pushSupport !== 'ok'" class="push-hint warning">
            <span class="material-symbols-outlined" aria-hidden="true">info</span>
            {{ PUSH_SUPPORT_MESSAGES[pushSupport] }}
          </p>
          <p v-else-if="pushPermission === 'denied'" class="push-hint warning">
            <span class="material-symbols-outlined" aria-hidden="true">block</span>
            Le notifiche sono bloccate per questo sito: sbloccale dalle impostazioni del sito (icona a sinistra dell'indirizzo, oppure Impostazioni → Notifiche), poi riattivale qui.
          </p>
          <div class="checkNot-container">
            Attiva notifiche push
            <label class="switch">
              <input
                type="checkbox"
                v-model="preferences.push"
                @change="toggleSubscribeUser"
                :disabled="pushBusy || pushSupport !== 'ok'"
                class="checkbox"
                id="pushNotification" />
              <span class="slider round"></span>
            </label>
          </div>
          <p v-if="isDesktop && pushSupport === 'ok'" class="push-hint">
            <span class="material-symbols-outlined" aria-hidden="true">computer</span>
            Su computer le notifiche arrivano solo mentre il browser è aperto: se è chiuso, arrivano tutte alla riapertura.
          </p>
          <div class="checkNot-container" v-show="preferences.push">
            Invia
            <select class="dashboard-select" v-model="preferences.pushNotificationTime" @change="updatePushDeliveryMode" style="width: fit-content" :disabled="!preferences.push">
              <!-- send_push_with_notifications -->
              <option value="false" selected>All'aggiunta della variazione</option>
              <option value="true">Insieme a email / telegram</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Notification Channels -->
      <div class="invioNotificheContainer impostazioni-sect" id="canali">
        <p style="padding-bottom: 10px" class="impostazioni-sect-title">
          <span class="material-symbols-outlined">chat_bubble</span>
          Canali notifiche
        </p>
        <div class="impostazioni-sect-content">
          <div class="checkNot-container sendEmail">
            Email
            <label class="switch">
              <input
                type="checkbox"
                v-model="preferences.email"
                @change="updatePreferences"
                class="checkbox"
                id="sendEmail" />
              <span class="slider round"></span>
            </label>
          </div>
          <div v-if="hasTelegram" class="checkNot-container sendTelegram">
            Telegram
            <label class="switch">
              <input
                type="checkbox"
                v-model="preferences.telegram"
                @change="updatePreferences"
                class="checkbox"
                id="sendTelegram" />
              <span class="slider round"></span>
            </label>
          </div>
        </div>
      </div>

      <!-- Opt-in activities: notified only if chosen -->
      <div v-if="optInCategories.length" class="impostazioni-sect invioNotificheContainer" id="facoltative" style="padding-bottom: 15px">
        <p style="padding-bottom: 10px" class="impostazioni-sect-title">
          <span class="material-symbols-outlined">volunteer_activism</span>
          Attività facoltative
        </p>
        <div class="impostazioni-sect-content">
          <p style="font-size: 12px; color: var(--on-surface)">
            Attiva le notifiche per le attività facoltative.
          </p>
          <div v-for="c in optInCategories" :key="c.id" class="optin-row">
            <div class="checkNot-container">
              <label :for="'optin-' + c.id">{{ c.label }}</label>
              <label class="switch">
                <input
                  :id="'optin-' + c.id"
                  type="checkbox"
                  class="checkbox"
                  :checked="optIn.includes(c.id)"
                  :disabled="savingOptIn"
                  @change="toggleOptIn(c.id, $event.target.checked)" />
                <span class="slider round"></span>
              </label>
            </div>
            <p class="optin-desc optin-example">Es. {{ c.example }}</p>
          </div>
        </div>
      </div>
    </div>

    <button class="btn filled" style="margin-top: 30px" @click="onLogout" ref="logoutBtn">
      <span class="material-symbols-outlined" aria-hidden="true">logout</span>
      Logout
    </button>
  </div>
</template>

<script setup>
  import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
  import { useRouter } from 'vue-router'
  import { useUserStore } from '@/stores/user'
  import { generateAlert } from '@/utils/alertbanner.js'
  import { loading, saveBtnParams, resetLoading } from '@/utils/loading.js'
  import {
    subscribeUser,
    setSendPushWithNotifications,
    getPushDevices,
    syncPushSubscription,
    getPushSupport,
    getPushPermission,
    isDesktopDevice,
    PUSH_SUPPORT_MESSAGES,
  } from '@/stores/push.js'

  const store = useUserStore()
  const router = useRouter()

  const preferences = ref({ email: false, telegram: false, push: false, pushNotificationTime: 'false' })
  const optInCategories = ref([])
  const optIn = ref([])
  const savingOptIn = ref(false)
  const notificationTime = ref('06:00')
  const notificationDay = ref('false')
  const isEditingTime = ref(false)
  const isSavingTime = ref(false)
  const pushEnabled = ref(false)
  const pushBusy = ref(false)
  const pushSupport = ref('ok')
  const pushPermission = ref('default')
  const isDesktop = ref(false)
  let pushLoadSeq = 0
  const timepickerInput = ref(null)
  const logoutBtn = ref(null)
  let logoutParams = null

  // Store original values for canceling
  const originalTime = ref('06:00')
  const originalDay = ref('false')

  let timepickerInstance = null

  const hasTelegram = computed(() => {
    const tg = store.user?.telegram || ''
    return tg.charAt(0) !== 'X'
  })

  onMounted(() => {
    // Load mdtimepicker script
    loadTimepickerScript()
    loadUserPreferences()
    store
      .fetchOptInCategories()
      .then((list) => (optInCategories.value = list || []))
      .catch((err) => console.warn('Opt-in categories unavailable', err))
    pushSupport.value = getPushSupport()
    pushPermission.value = getPushPermission()
    isDesktop.value = isDesktopDevice()
    window.addEventListener('push:changed', onPushChanged)
    loadUserPushSubscription()
  })

  onBeforeUnmount(() => {
    window.removeEventListener('push:changed', onPushChanged)
  })

  // PushDevices removed this device (dead subscription, failed test push)
  function onPushChanged(e) {
    if (e?.detail?.source !== 'devices') return
    if (e.detail.device_id && e.detail.device_id === localStorage.getItem('device_id')) {
      pushEnabled.value = false
      preferences.value.push = false
      preferences.value.pushNotificationTime = 'false'
    }
  }

  // Watch for user data changes and reload preferences
  watch(
    () => store.user,
    (newUser) => {
      if (newUser) {
        loadUserPreferences()
        loadUserPushSubscription()
      }
    },
    { immediate: true, deep: true }
  )

  async function toggleSubscribeUser() {
    const desired = preferences.value.push
    pushLoadSeq++ // a load still running must not overwrite this choice
    pushBusy.value = true
    // Optimistic UI: update the UI immediately so the toggle feels responsive
    pushEnabled.value = desired

    try {
      // First await in the click handler: the permission prompt must stay inside the click
      await subscribeUser(desired)
      // Fetched once, also handed to PushDevices.vue (null: it reloads by itself)
      let updatedDevices = null
      try {
        updatedDevices = await getPushDevices()
      } catch (e) {
        console.warn('Could not fetch updated push devices after subscribe/unsubscribe', e)
      }
      // A renewed subscription keeps its row: show its delivery mode
      const mine = updatedDevices?.find((d) => d.device_id === localStorage.getItem('device_id'))
      preferences.value.pushNotificationTime = desired && mine?.send_push_with_notifications ? 'true' : 'false'

      // Notify other components (e.g., PushDevices.vue) to refresh device list
      try {
        const evt = new CustomEvent('push:changed', {
          detail: {
            source: 'settings',
            action: desired ? 'added' : 'removed',
            device_id: localStorage.getItem('device_id') || null,
            endpoint: localStorage.getItem('endpoint') || null,
            devices: updatedDevices,
          },
        })
        window.dispatchEvent(evt)
      } catch (e) {
        console.warn('Could not dispatch push:changed event', e)
      }
    } catch (err) {
      console.error('Failed to subscribe/unsubscribe user for push notifications:', err)
      generateAlert('error', err.message || 'Si è verificato un errore. Riprova più tardi.')
      // Revert optimistic change on error
      preferences.value.push = !desired
      pushEnabled.value = !desired
      if (!pushEnabled.value) preferences.value.pushNotificationTime = 'false'
    } finally {
      pushBusy.value = false
      pushPermission.value = getPushPermission()
    }
  }

  // On = this browser has a subscription and the backend has its device row
  async function loadUserPushSubscription() {
    if (!store.user || pushBusy.value) return
    const seq = ++pushLoadSeq

    const sub = await syncPushSubscription()
    const deviceId = localStorage.getItem('device_id')
    let matched = null
    if (sub !== null && deviceId) {
      try {
        const devices = await getPushDevices()
        matched = devices.find((d) => d.device_id === deviceId) || null
      } catch (err) {
        console.error('Error fetching push devices:', err)
        return // keep the current state
      }
    }
    if (seq !== pushLoadSeq) return

    pushEnabled.value = Boolean(matched)
    preferences.value.push = Boolean(matched)
    preferences.value.pushNotificationTime = matched?.send_push_with_notifications ? 'true' : 'false'
  }

  function loadTimepickerScript() {
    // Check if mdtimepicker is already loaded
    if (window.mdtimepicker) {
      nextTick(() => initTimepicker())
      return
    }

    // Load the script
    const script = document.createElement('script')
    script.src = '/mdtimepicker.js'
    script.onload = () => {
      nextTick(() => initTimepicker())
    }
    script.onerror = () => {
      console.error('Failed to load mdtimepicker.js')
    }
    document.head.appendChild(script)
  }

  function initTimepicker() {
    if (!timepickerInput.value) {
      console.warn('Timepicker input ref not available')
      return
    }

    if (!window.mdtimepicker) {
      console.warn('mdtimepicker not loaded')
      return
    }

    try {
      const dayBefore = notificationDay.value === 'true'
      const config = {
        is24hour: true,
        theme: 'dark',
        clearBtn: false,
        minTime: '0:00',
        maxTime: dayBefore ? '23:55' : '08:10',
      }

      // Initialize using the element directly (not jQuery selector)
      timepickerInstance = window.mdtimepicker(timepickerInput.value, config)

      // Set initial value
      if (notificationTime.value) {
        window.mdtimepicker(timepickerInput.value, 'setValue', notificationTime.value)
      }

      // Listen for input changes - mdtimepicker updates the input value directly
      timepickerInput.value.addEventListener('input', (e) => {
        notificationTime.value = e.target.value
      })

      timepickerInput.value.addEventListener('change', (e) => {
        notificationTime.value = e.target.value
      })
    } catch (error) {
      console.error('Error initializing mdtimepicker:', error)
    }
  }

  function destroyTimepicker() {
    if (timepickerInput.value && window.mdtimepicker) {
      try {
        window.mdtimepicker(timepickerInput.value, 'destroy')
        timepickerInstance = null
      } catch (e) {
        console.warn('Error destroying timepicker:', e)
      }
    }
  }

  function reinitTimepicker() {
    nextTick(() => {
      destroyTimepicker()
      initTimepicker()
    })
  }

  // Watch for day change to update timepicker constraints
  watch(notificationDay, (newDay) => {
    if (!isEditingTime.value) return
    reinitTimepicker()
  })

  function loadUserPreferences() {
    const user = store.user
    if (!user) return

    // Load notification preferences (0=none, 1=telegram, 2=email, 3=both)
    const pref = user.notification_preferences ?? 0
    preferences.value = {
      ...preferences.value,
      email: pref === 2 || pref === 3,
      telegram: pref === 1 || pref === 3,
    }

    optIn.value = [...(user.notify_optin || [])]

    // Load notification time
    if (user.notification_time) {
      const time = user.notification_time
      notificationTime.value = time.slice(0, 5) // HH:mm format
    }
    notificationDay.value = String(user.notification_day_before || false)

    // Store originals
    originalTime.value = notificationTime.value
    originalDay.value = notificationDay.value

    // Update timepicker if already initialized
    if (timepickerInput.value && window.mdtimepicker) {
      nextTick(() => {
        window.mdtimepicker(timepickerInput.value, 'setValue', notificationTime.value)
      })
    }
  }

  async function updatePreferences() {
    try {
      const email_val = preferences.value.email
      const telegram_val = preferences.value.telegram
      const pref = {
        email: email_val,
        telegram: telegram_val,
      }
      await store.updateNotificationPreferences(pref)
    } catch (err) {
      console.error('Failed to update preferences:', err)
      generateAlert('error', 'Si è verificato un errore. Riprova più tardi.')
      // Revert on error
      loadUserPreferences()
    }
  }

  async function toggleOptIn(id, on) {
    const before = optIn.value
    optIn.value = on ? [...new Set([...before, id])] : before.filter((x) => x !== id)
    savingOptIn.value = true
    try {
      await store.updateNotifyOptin(optIn.value)
    } catch (err) {
      console.error('Failed to update opt-in categories:', err)
      generateAlert('error', 'Si è verificato un errore. Riprova più tardi.')
      optIn.value = before
    } finally {
      savingOptIn.value = false
    }
  }

  async function updatePushDeliveryMode() {
    if (!preferences.value.push) return
    const value = preferences.value.pushNotificationTime === 'true'
    try {
      await setSendPushWithNotifications(value)
    } catch (err) {
      console.error('Failed to update push delivery mode', err)
      generateAlert('error', 'Errore aggiornando preferenza push.')
      preferences.value.pushNotificationTime = value ? 'false' : 'true'
    }
  }

  function startEditTime() {
    isEditingTime.value = true
    nextTick(() => {
      reinitTimepicker()
    })
  }

  function cancelEditTime() {
    notificationTime.value = originalTime.value
    notificationDay.value = originalDay.value
    isEditingTime.value = false

    // Update timepicker display
    if (timepickerInput.value && window.mdtimepicker) {
      window.mdtimepicker(timepickerInput.value, 'setValue', originalTime.value)
    }
  }

  async function saveNotificationTime() {
    // Get the current value from the input (mdtimepicker updates it directly)
    const time = timepickerInput.value?.value || notificationTime.value
    const dayBefore = notificationDay.value === 'true'

    // Validation
    if (!time) {
      generateAlert('error', 'Inserisci un orario valido.')
      return
    }

    // If same day (morning), time must be before 08:10
    if (!dayBefore && time > '08:10') {
      generateAlert('error', 'Per notifiche alla mattina, inserisci un orario prima delle 08:10.')
      return
    }

    try {
      isSavingTime.value = true

      await store.updateNotificationTime(time, dayBefore)

      // Update local state
      notificationTime.value = time
      originalTime.value = time
      originalDay.value = String(dayBefore)

      // Exit edit mode on success
      isEditingTime.value = false

      generateAlert('success', 'Orario aggiornato con successo!')
    } catch (err) {
      console.error('Failed to update notification time:', err)
      generateAlert('error', 'Si è verificato un errore. Riprova più tardi.')
    } finally {
      isSavingTime.value = false
    }
  }

  async function onLogout() {
    try {
      logoutParams = saveBtnParams(logoutBtn.value)
      loading(logoutBtn.value)
      await store.logout()
    } finally {
      if (logoutParams) {
        resetLoading(logoutBtn.value, logoutParams)
      }
      router.push('/')
    }
  }
</script>

<style src="@/assets/css/mdtimepicker.css"></style>
<style scoped src="@/assets/css/dashboard.css"></style>
<style scoped>
  .impostazioni-sect-title .material-symbols-outlined {
    color: var(--on-surface-primary);
  }
  .impostazioni-sect-title{
    font-weight: 600;
    font-size: 1.1rem;
  }
  .dashboard-toEdit-btns .btn {
    color: var(--on-surface);
  }
  .impostazioni-sect-content{
    padding: 0 25px;
  }
  .push-hint {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin: 4px 0 10px;
    font-size: 12px;
    line-height: 1.45;
    color: var(--on-surface-variant);
  }
  .push-hint .material-symbols-outlined {
    font-size: 18px;
    flex-shrink: 0;
  }
  .push-hint.warning {
    color: var(--warning-soft);
  }
  .optin-row + .optin-row {
    margin-top: 6px;
  }
  .optin-row .checkNot-container label:first-child {
    cursor: pointer;
  }
  .optin-desc {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--on-surface-variant);
  }
  .optin-example {
    font-size: 11px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .optin-row .checkNot-container {
    padding-bottom: 0;
    line-height: 1.5rem;
  }
</style>
