import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import {
  DEFAULT_TV_MEDIA, detectAudioType, effectiveTvMediaMode, normalizeTvMedia, parseTvVideoUrl,
  resolveTvMusicUrl, resolveTvVideos, splitTvInstructions, TV_MUSIC_TRACKS,
} from '../src/lib/tv-media.ts'
import {
  buildTvPalette, contrastWithWhite, getTvTicket, mergeTvNext, pickTvHero, resolveTvPrivacyMode, spokenTvTicket,
} from '../src/lib/tv-ticket.ts'
import { DEFAULT_TV_CONFIG, mergeTvConfig } from '../src/lib/tv-config.ts'
import { buildLabQueueProjection, buildTvQueuePayload } from '../src/lib/queue-projections.ts'

test('codes: C for the clinic, L for the lab, turn number when the code is missing, masked or hidden', () => {
  assert.equal(getTvTicket({ patientCode: '1001', queueNumber: 5 }, 'clinic', 'patient_code').label, 'C-1001')
  assert.equal(getTvTicket({ patientCode: '1005', labQueueNumber: 2 }, 'lab', 'patient_name').label, 'L-1005')
  assert.equal(getTvTicket({ patientCode: '••••', labQueueNumber: 2 }, 'lab', 'patient_code').label, 'L-2')
  assert.equal(getTvTicket({ patientCode: '', queue_number: 7 }, 'clinic', 'patient_code').label, 'C-7')
  assert.equal(getTvTicket({ patientCode: '1001', queueNumber: 5 }, 'clinic', 'turn_only').label, 'C-5')
  assert.equal(getTvTicket(null, 'clinic', 'patient_code'), null)
  const ticket = getTvTicket({ patientCode: '1005' }, 'lab', 'patient_code')
  assert.equal(ticket.isPatientCode, true)
  assert.equal(spokenTvTicket(ticket, 'lab'), 'إل 1005')
})

test('the latest call is the big one and the next list alternates both rooms in their own order', () => {
  const clinic = { id: 'a', calledAt: '2026-12-21T10:00:00Z' }
  const lab = { id: 'l', calledAt: '2026-12-21T10:05:00Z' }
  assert.equal(pickTvHero(clinic, lab).hero.item.id, 'l')
  assert.equal(pickTvHero(clinic, lab).other.item.id, 'a')
  assert.equal(pickTvHero(clinic, null).other, null)
  assert.equal(pickTvHero(null, null).hero, null)
  const ids = mergeTvNext([{ id: 1 }, { id: 2 }, { id: 3 }], [{ id: 'x' }], 3).map((n) => n.item.id)
  assert.deepEqual(ids, [1, 'x', 2])
})

test('old saved defaults move to the new look once; real choices and new-form choices stay', () => {
  const old = mergeTvConfig(DEFAULT_TV_CONFIG, {
    themeMode: 'dark', displayPrivacyMode: 'turn_only', showPatientName: false, labAccentColor: '#14B8A6',
    tickerText: 'إجازة الجمعة', voiceGender: 'male', nextCount: 7,
  })
  assert.equal(old.themeMode, 'light')
  assert.equal(old.displayPrivacyMode, 'patient_code')
  assert.equal(old.labAccentColor, '')
  assert.equal(old.showTicker, true)
  assert.equal(old.voiceGender, 'male')
  assert.equal(old.nextCount, 7)
  const saved = mergeTvConfig(DEFAULT_TV_CONFIG, { ...old, themeMode: 'dark', displayPrivacyMode: 'turn_only', showTicker: false })
  assert.equal(saved.themeMode, 'dark')
  assert.equal(saved.displayPrivacyMode, 'turn_only')
  assert.equal(saved.showTicker, false)
  assert.equal(resolveTvPrivacyMode({ displayPrivacyMode: 'patient_name' }), 'patient_name')
})

test('the server only sends the patient code when the doctor allows it', () => {
  const date = '2026-12-21'
  const payload = (clinic) => buildTvQueuePayload({
    clinicId: 'c', clinic: { id: 'c', labEnabled: true, ...clinic }, date, serverTime: `${date}T10:00:00Z`,
    appointments: [{ id: 'a', date, status: 'in_progress', queue_number: 1, patientCode: '1001', patientName: 'تجربة' }],
  }).tvQueue.currentPatient
  const oldDefault = payload({ tvSettings: { displayPrivacyMode: 'turn_only', showPatientName: false } })
  assert.equal(oldDefault.patientCode, '1001')
  assert.equal(oldDefault.patientName, 'مريض #1')
  assert.equal(payload({ tvSettings: { displayPrivacyMode: 'turn_only', layoutVersion: 2 } }).patientCode, undefined)
  assert.equal(payload({ patientPrivacy: { showPatientCode: false } }).patientCode, undefined)
  const lab = buildLabQueueProjection({
    clinic: { tvSettings: { displayPrivacyMode: 'turn_only', layoutVersion: 2 } }, date,
    labOrders: [{ id: 'l', orderDate: date, status: 'sample_collected', labQueueNumber: 1, patientCode: '1005' }],
  })
  assert.equal(lab.currentLabOrder.patientCode, '••••')
})

test('video links: YouTube shapes and direct files only', () => {
  const id = 'dQw4w9WgXcQ'
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&t=3s`, `https://youtu.be/${id}?si=abc`, `https://youtube.com/shorts/${id}`,
    `https://m.youtube.com/watch?v=${id}`, `https://www.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`,
  ]) assert.deepEqual(parseTvVideoUrl(url), { kind: 'youtube', id }, url)
  assert.equal(parseTvVideoUrl('https://cdn.example.com/a.mp4').kind, 'file')
  for (const url of ['', 'javascript:alert(1)', 'http://youtu.be/dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://example.com/page', 'https://youtu.be/"><script>']) {
    assert.equal(parseTvVideoUrl(url), null, url)
  }
})

test('media settings are clamped, unknown values fall back, and empty lists show the instructions', () => {
  const m = normalizeTvMedia({
    mode: 'images', slideSeconds: 500, slideTransition: 'spin', images: ['javascript:1', 'https://a.com/1.webp'],
    musicUrl: 'http://a.com/x.mp3', musicVolume: 9, musicTrack: '../../x', muted: 1,
  })
  assert.equal(m.slideSeconds, 60)
  assert.equal(m.slideTransition, 'fade')
  assert.deepEqual(m.images, ['https://a.com/1.webp'])
  assert.equal(m.musicUrl, '')
  assert.equal(m.musicVolume, 1)
  assert.equal(m.musicTrack, 'soft-piano')
  assert.equal(m.muted, true)
  assert.equal(effectiveTvMediaMode(DEFAULT_TV_MEDIA), 'instructions')
  assert.equal(effectiveTvMediaMode({ ...DEFAULT_TV_MEDIA, videoUrls: ['https://example.com'] }), 'instructions')
  assert.equal(effectiveTvMediaMode(m), 'images')
  assert.equal(resolveTvVideos({ videoUrls: ['bad', 'https://youtu.be/dQw4w9WgXcQ'] }).length, 1)
  assert.deepEqual(splitTvInstructions(' أول \n\n تاني ', []), ['أول', 'تاني'])
  assert.deepEqual(splitTvInstructions('  ', ['جاهز']), ['جاهز'])
})

test('all five built-in tracks exist and resolve to their file', () => {
  assert.equal(TV_MUSIC_TRACKS.length, 5)
  for (const { id } of TV_MUSIC_TRACKS) {
    const url = resolveTvMusicUrl({ ...DEFAULT_TV_MEDIA, music: 'preset', musicTrack: id })
    assert.ok(existsSync(`public${url}`) && statSync(`public${url}`).size > 500_000, id)
  }
  assert.equal(resolveTvMusicUrl(DEFAULT_TV_MEDIA), null)
})

test('uploaded music is recognised by its bytes, not its name', () => {
  const bytes = (text) => Uint8Array.from(text.padEnd(16, '\0'), (c) => c.charCodeAt(0))
  assert.equal(detectAudioType(bytes('ID3')), 'audio/mpeg')
  assert.equal(detectAudioType(Uint8Array.from([0xff, 0xfb, 0x90, ...Array(13).fill(0)])), 'audio/mpeg')
  assert.equal(detectAudioType(bytes('RIFF....WAVE')), 'audio/wav')
  assert.equal(detectAudioType(bytes('\0\0\0 ftypM4A ')), 'audio/mp4')
  assert.equal(detectAudioType(bytes('OggS')), 'audio/ogg')
  for (const bad of ['<html><script>', 'RIFF....WEBP', '\x89PNG', 'MZ']) assert.equal(detectAudioType(bytes(bad)), null, bad)
})

test('white text on the panel stays readable for any clinic colour', () => {
  for (const color of ['#087CF4', '#FFFFFF', '#FFE600', '#02CFF3', '#B3245E', 'nonsense', undefined]) {
    assert.ok(contrastWithWhite(buildTvPalette(color).panel) >= 4.5, String(color))
  }
})
