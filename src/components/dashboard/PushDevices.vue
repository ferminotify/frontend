<template>
    <div class="sub-section" id="dispositivi-push">
        <h2>
            <span class="material-symbols-outlined">devices</span>
            Dispositivi Push
        </h2>
        <p>Gestisci i dispositivi registrati per le notifiche push. Usa <b>Invia notifica di prova</b> per ricevere subito una notifica demo e verificare che funzioni.</p>
        <div v-if="loadingDevices" class="submit-lds-grid" style="margin:15px 0">
            <div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div>
        </div>
        <div v-else class="push-list">
            <div v-if="devices.length === 0" style="padding:15px;color:var(--on-surface)">
                Nessun dispositivo registrato.
            </div>
            <div
                v-for="d in devices"
                :key="d.device_id"
                class="push-device"
                :class="{ current: d.device_id === currentDeviceId }"
            >
                <div class="device-info">
                    <div class="device-info-name">
                        <div
                            :id="d.device_id"
                            :contenteditable="editingId === d.device_id"
                            @input="onContentInput($event, d.device_id)"
                            @keydown.enter.prevent="saveEdit(d)"
                            @keydown.esc.prevent="cancelEdit"
                            tabindex="0"
                            class="device-info-input"
                        >{{ d.device_info }}</div>
                        <div v-if="editingId === d.device_id" style="display:flex; gap:15px; align-items:center;">
                            <button class="btn text" @click="saveEdit(d)"><span class="material-symbols-outlined">check</span></button>
                            <button class="btn" @click="cancelEdit"><span class="material-symbols-outlined">close</span></button>
                        </div>
                        <div v-else>
                            <a v-if="d.device_id === currentDeviceId" class="btn text material-symbols-outlined" @click="startEdit(d)">edit</a>
                        </div>
                        <small v-if="d.device_id === currentDeviceId" class="pill">Questo dispositivo</small>
                    </div>
                    <small>dal {{ formatDate(d.created_at) }}</small>
                    <small style="font-size:12px;color:var(--on-surface); display:flex; gap:6px">
                        <span class="material-symbols-outlined">schedule_send</span>
                        {{ d.send_push_with_notifications ? 'Invia insieme a email/telegram' : "Invia all'aggiunta della variazione" }}
                    </small>
                    
                </div>
                <div class="device-actions">
                    <button
                        class="btn text"
                        :disabled="testing[d.device_id]"
                        @click="sendTest(d)"
                        title="Invia una notifica push demo a questo dispositivo per verificare che le notifiche arrivino"
                    >
                        <span class="material-symbols-outlined">notifications_active</span>
                        {{ testing[d.device_id] ? 'Invio in corso…' : 'Invia notifica di prova' }}
                    </button>
                    <button v-if="d.device_id !== currentDeviceId" class="btn outlined" @click="removeDevice(d)" ref="submitBtnRef">Rimuovi</button>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import Modal from '@/components/common/Modal.vue'
import { ref, onMounted, onBeforeUnmount, nextTick, createApp } from 'vue'
import { generateAlert } from '@/utils/alertbanner.js'
import { getPushDevices, deletePushDevice, updatePushDeviceInfo, sendTestPush, syncPushSubscription } from '@/stores/push.js'
import { loading, saveBtnParams, resetLoading } from '@/utils/loading.js'

const devices = ref([])
const loadingDevices = ref(false)
const removing = ref({})
const testing = ref({})
// Set on the first subscribe: re-read when push changes
const currentDeviceId = ref(localStorage.getItem('device_id') || '')
const editingId = ref(null)
const editText = ref('')
const btnParams = ref(null)
const submitBtnRef = ref(null)

onMounted(() => {
    loadDevices()
})

function onPushChanged(e) {
    // Simply reload devices when push subscription state changes elsewhere
    try {
        // If the event provides an updated devices array, use it to avoid refetch
        const payload = e?.detail || {}
        if (payload.source === 'devices') return
        currentDeviceId.value = localStorage.getItem('device_id') || ''
        if (payload.devices && Array.isArray(payload.devices)) {
            devices.value = payload.devices
            loadingDevices.value = false
        } else {
            loadDevices()
        }
    } catch (err) {
        console.warn('Error reloading push devices after change event', err)
    }
}

onMounted(() => {
    window.addEventListener('push:changed', onPushChanged)
})

onBeforeUnmount(() => {
    window.removeEventListener('push:changed', onPushChanged)
})

async function loadDevices() {
    loadingDevices.value = true
    try {
        // Renewed endpoint first reported to the backend (shared run with Settings/main.js)
        const sub = await syncPushSubscription()
        currentDeviceId.value = localStorage.getItem('device_id') || ''
        devices.value = await getPushDevices()
        // Browser without a usable subscription (permission revoked, data cleared): its row only fails
        if (sub === null && devices.value.some(x => x.device_id === currentDeviceId.value)) {
            await removeDeadCurrentDevice()
        }
    } catch (e) {
        console.error('[push] fetchDevices error', e)
        generateAlert('error', e.message || 'Errore caricando i dispositivi.')
    } finally {
        loadingDevices.value = false
    }
}

async function removeDeadCurrentDevice() {
    try {
        if (await deletePushDevice(currentDeviceId.value)) forgetCurrentDevice()
    } catch (e) {
        console.error('[push] removeDeadCurrentDevice error', e)
    }
}

// Current device row gone: update the list and the Settings switch
function forgetCurrentDevice() {
    devices.value = devices.value.filter(x => x.device_id !== currentDeviceId.value)
    localStorage.removeItem('endpoint')
    window.dispatchEvent(new CustomEvent('push:changed', {
        detail: { source: 'devices', action: 'removed', device_id: currentDeviceId.value },
    }))
}

function startEdit(d) {
    if (d.device_id !== currentDeviceId.value) {
        generateAlert('error', 'Puoi modificare solo il dispositivo corrente.')
        return
    }
    editingId.value = d.device_id
    editText.value = d.device_info || ''
    nextTick(() => {
        const el = document.getElementById(d.device_id)
        if (el) {
            el.focus()
            placeCaretAtEnd(el)
        }
    })
}

function onContentInput(event) {
    // keep editText in sync with the contenteditable div
    editText.value = (event.target && event.target.innerText) ? event.target.innerText : ''
}

function cancelEdit() {
    // restore original text in the element
    try {
        if (editingId.value) {
            const el = document.getElementById(editingId.value)
            const device = devices.value.find(x => x.device_id === editingId.value)
            if (el && device) el.innerText = device.device_info
        }
    } catch (e) {
        console.error('[push] cancelEdit restore error', e)
    }
    editingId.value = null
    editText.value = ''
}

async function saveEdit(d) {
    try {
        const device = devices.value.find(x => x.device_id === d.device_id)
        if (!device) return
        // Prefer the editText value, fallback to element content
        const el = document.getElementById(d.device_id)
        const raw = (editText.value || (el && el.innerText) || '').trim()
        if (!raw) {
            generateAlert('error', 'Il nome dispositivo non può essere vuoto.')
            return
        }
        device.device_info = raw
        if (el) el.innerText = raw
        editingId.value = null
        editText.value = ''
        // store update
        await updatePushDeviceInfo(d.device_id, raw)
    } catch (e) {
        console.error('[push] saveEdit error', e)
        generateAlert('error', e.message || 'Errore salvando il dispositivo.')
    }
}

function placeCaretAtEnd(el) {
    try {
        const range = document.createRange()
        range.selectNodeContents(el)
        range.collapse(false)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
    } catch (e) {
        // ignore
    }
}

function formatDate(ts) {
    try {
        if (!ts) return ''
        return new Date(ts).toLocaleDateString('it-IT')
    } catch {
        return ts
    }
}

async function removeDevice(d) {
    // show modal confirmation
    const confirmed = await new Promise((resolve) => {
        const modal = createApp(Modal, {
            title: 'Conferma rimozione dispositivo',
            subject: `Rimuovere ${d.device_info} dalle notifiche push?`,
            confirmLabel: 'Rimuovi',
            cancelLabel: 'Annulla',
            onConfirm: () => {
                resolve(true)
                modal.unmount()
                document.body.removeChild(container)
            },
            onCancel: () => {
                resolve(false)
                modal.unmount()
                document.body.removeChild(container)
            }
        })
        const container = document.createElement('div')
        document.body.appendChild(container)
        modal.mount(container)
    })
    if (!confirmed) return
    // loading state
    if (!btnParams.value) btnParams.value = saveBtnParams(submitBtnRef.value)
    loading(submitBtnRef.value)
    removing.value[d.device_id] = true
    try {
        const deleted = await deletePushDevice(d.device_id)
        if (deleted) {
            devices.value = devices.value.filter(x => x.device_id !== d.device_id)
        } else {
            throw new Error('Il dispositivo non è stato eliminato.')
        }
    } catch (e) {
        console.error('[push] removeDevice error', e)
        generateAlert('error', e.message || 'Errore rimuovendo il dispositivo.')
        resetLoading(btnParams.value)
    } finally {
        removing.value[d.device_id] = false
    }
}

async function sendTest(d) {
    if (testing.value[d.device_id]) return
    testing.value[d.device_id] = true
    try {
        await sendTestPush(d.device_id)
        generateAlert('success', `Notifica di prova inviata a ${d.device_info}.`)
    } catch (e) {
        generateAlert('error', e.message || 'Errore inviando la notifica di prova.')
        if (e.removed) {
            if (d.device_id === currentDeviceId.value) forgetCurrentDevice()
            else devices.value = devices.value.filter(x => x.device_id !== d.device_id)
        }
    } finally {
        testing.value[d.device_id] = false
    }
}

// per-device toggle removed: delivery mode is displayed read-only here
</script>

<style scoped src="@/assets/css/dashboard.css"></style>
<style scoped>
.push-list{
    display: flex;
    flex-direction: column;
    margin-top: 15px;
}
.push-device{
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    padding: 15px;
    border-top: 1px solid var(--divider);
}
.push-list .push-device:last-child{
    border-bottom: 1px solid var(--divider);
}
.device-actions{
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
}
.device-actions .btn{
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.device-info-name{
    display: flex;
    align-items: center;
    gap: 15px;
    font-weight: 600;
}
.device-info-input:focus{
    background: transparent;
    color: var(--on-surface);
    outline: 0;
    border-bottom: 1px solid var(--divider);
    padding: 2px 0;
}
.pill{
    background-color: var(--primary);
    color: var(--on-primary);
    font-size: 0.75rem;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 15px;
    text-align: center;
}
</style>