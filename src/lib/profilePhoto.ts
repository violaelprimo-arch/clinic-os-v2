export const MAX_IMAGE_SIZE_MB = 2
export const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024 // 2,097,152 bytes

export function isProfilePhotoFolder(folder: string) {
  return folder === 'doctor_photos' || folder === 'hero'
}

export function imageLimitMB(_folder?: string) {
  return MAX_IMAGE_SIZE_MB
}
