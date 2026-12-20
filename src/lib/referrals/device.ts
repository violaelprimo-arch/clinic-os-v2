/** Random per-browser id used only to flag self-referrals for owner review. */
export function getReferralDeviceId(): string {
  try {
    const key = 'yc_device_id'
    let id = localStorage.getItem(key)
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = crypto.randomUUID().replace(/-/g, '')
      localStorage.setItem(key, id)
    }
    return id
  } catch {
    return ''
  }
}
