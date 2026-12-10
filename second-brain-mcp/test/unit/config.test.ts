// Unit tests for settings: per-repo project lists, bot logins, and refusing keys that bypass row-level security.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botEnvName, ConfigError, readConfig, readSupabaseConfig } from '../../src/config.ts'

const base = {
  SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SECOND_BRAIN_PROJECTS: 'kareernxt',
  BRAIN_BOT_KAREERNXT_EMAIL: 'bot@example.com',
  BRAIN_BOT_KAREERNXT_PASSWORD: 'pw',
}

test('reads one project and its bot', () => {
  const config = readConfig(base)
  assert.deepEqual(config.projects, ['kareernxt'])
  assert.equal(config.bots.kareernxt?.email, 'bot@example.com')
})

test('bot settings are named after the slug', () => {
  assert.equal(botEnvName('botai-services', 'PASSWORD'), 'BRAIN_BOT_BOTAI_SERVICES_PASSWORD')
})

test('every missing setting is listed', () => {
  assert.throws(() => readConfig({ ...base, SECOND_BRAIN_PROJECTS: 'kareernxt, botai-services' }), (e: Error) => e instanceof ConfigError && /BRAIN_BOT_BOTAI_SERVICES_EMAIL/.test(e.message) && /BRAIN_BOT_BOTAI_SERVICES_PASSWORD/.test(e.message))
  assert.throws(() => readConfig({ ...base, SECOND_BRAIN_PROJECTS: '' }), /SECOND_BRAIN_PROJECTS is not set/)
})

test('secret and service-role keys are refused', () => {
  assert.throws(() => readConfig({ ...base, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }), /secret key/)
  const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')
  assert.throws(() => readConfig({ ...base, SUPABASE_PUBLISHABLE_KEY: `x.${payload}.y` }), /service-role/)
  const anon = Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')
  assert.doesNotThrow(() => readConfig({ ...base, SUPABASE_PUBLISHABLE_KEY: `x.${anon}.y` }))
})

test('the Supabase URL must be an https project URL', () => {
  assert.throws(() => readConfig({ ...base, SUPABASE_URL: 'http://evil.example.com' }), /SUPABASE_URL/)
})

test('the remote face falls back to the console build settings', () => {
  const config = readSupabaseConfig({ VITE_SUPABASE_URL: 'https://abc.supabase.co/', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_vite' })
  assert.equal(config.supabaseUrl, 'https://abc.supabase.co')
  assert.equal(config.publishableKey, 'sb_publishable_vite')
  assert.equal(readSupabaseConfig({ ...base, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_vite' }).publishableKey, 'sb_publishable_test', 'its own settings win')
  assert.throws(() => readSupabaseConfig({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }), ConfigError)
})
