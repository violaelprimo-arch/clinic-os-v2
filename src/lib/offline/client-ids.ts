/**
 * Ids made on the device for records the server will create later. The
 * prescriptions API accepts an unused id with this prefix for a new
 * prescription (see CLIENT_PRESCRIPTION_ID in the route), so saves made
 * offline, and any later edits, all land on the same document.
 */
export const CLIENT_PRESCRIPTION_ID = /^rx_c_[a-z0-9]{8,40}_[a-z0-9]{6,40}$/

export function newClientPrescriptionId(): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    : `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 20)
  return `rx_c_${Date.now().toString(36)}_${random}`
}
