#!/usr/bin/env node
// Convert a wealth-tracker backup into a GainMore backup.
// Usage: node convert-wealth-tracker-gainmore.js <input.json> [output.json]

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const inputPath = process.argv[2]
if (!inputPath) {
  console.error('Usage: node convert-wealth-tracker-gainmore.js <input.json> [output.json]')
  process.exit(1)
}

const source = JSON.parse(readFileSync(resolve(inputPath), 'utf8'))
const backup = toGainmoreBackup(source)
const outputPath = process.argv[3]
  ? resolve(process.argv[3])
  : resolve(dirname(resolve(inputPath)), `gainmore-backup-${backup.exportedAt.slice(0, 10)}.json`)

writeFileSync(outputPath, `${JSON.stringify(backup, null, 2)}\n`)
const { assets, records, notes, goals, customCurrencies } = backup.data
console.log(
  `Wrote ${outputPath} (${assets.length} assets, ${records.length} records, ${notes.length} notes, ${goals.length} goals, ${customCurrencies.length} currencies)`,
)

function toGainmoreBackup(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid backup file.')
  if (input.app !== 'wealth-tracker' && input.app !== 'gainmore') fail('Invalid backup file.')
  const data = input.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Invalid backup file.')

  const records = asArray(data.records)
    .flatMap((item) => {
      const record = cleanRecord(item)
      return record ? [record] : []
    })
    .sort((a, b) => {
      const created = createdMillis(a.created) - createdMillis(b.created)
      return created || a.datetime.localeCompare(b.datetime)
    })

  return {
    app: 'gainmore',
    version: 1,
    exportedAt: toIsoTimestamp(input.exportedAt) ?? new Date().toISOString(),
    data: {
      assets: asArray(data.assets).flatMap((item) => {
        const asset = cleanAsset(item)
        return asset ? [asset] : []
      }),
      records,
      notes: asArray(data.notes ?? data.insights).flatMap((item) => {
        const note = cleanNote(item)
        return note ? [note] : []
      }),
      goals: asArray(data.goals).flatMap((item) => {
        const goal = cleanGoal(item)
        return goal ? [goal] : []
      }),
      customCurrencies: asArray(data.customCurrencies).flatMap((item) => {
        const currency = cleanCurrency(item)
        return currency ? [currency] : []
      }),
    },
  }
}

function cleanAsset(item) {
  if (!isRecord(item)) return null
  const type = asText(item.type)
  const datetime = toDateOnly(item.datetime)
  const amount = normalizeAmount(item)
  if (!type || !datetime || amount === null) return null
  return {
    type,
    alias: asText(item.alias) || type,
    amount,
    note: asText(item.note),
    risk: asText(item.risk) || 'LOW',
    liquidity: asText(item.liquidity) || 'GOOD',
    tags: asText(item.tags),
    currency: asText(item.currency).toUpperCase() || 'CNY',
    datetime,
    created: toIsoTimestamp(item.created),
    updated: toIsoTimestamp(item.updated),
  }
}

function cleanRecord(item) {
  const asset = cleanAsset(item)
  if (!asset) return null
  return {
    type: asset.type,
    alias: asset.alias,
    amount: asset.amount,
    note: asset.note,
    risk: asset.risk,
    liquidity: asset.liquidity,
    tags: asset.tags,
    currency: asset.currency,
    datetime: asset.datetime,
    created: asset.created,
  }
}

function cleanNote(item) {
  if (!isRecord(item)) return null
  const title = asText(item.title)
  const content = typeof item.content === 'string' ? item.content : ''
  if (!title || !content) return null
  return {
    title,
    content,
    tags: asText(item.tags),
    created: toIsoTimestamp(item.created),
    updated: toIsoTimestamp(item.updated),
  }
}

function cleanGoal(item) {
  if (!isRecord(item)) return null
  const name = asText(item.name)
  const amount = roundMoney(Number(item.amount))
  const deadline = item.deadline == null || item.deadline === '' ? null : toDateOnly(item.deadline)
  if (!name || !Number.isFinite(amount) || amount <= 0) return null
  if (item.deadline && !deadline) return null
  return {
    name,
    amount,
    currency: asText(item.currency).toUpperCase() || 'CNY',
    deadline,
    achievedAt: toIsoTimestamp(item.achievedAt),
    created: toIsoTimestamp(item.created),
    updated: toIsoTimestamp(item.updated),
  }
}

function cleanCurrency(item) {
  if (!isRecord(item)) return null
  const code = asText(item.code).toUpperCase()
  const symbol = asText(item.symbol)
  const exchangeRate = Number(item.exchangeRate)
  if (!code || !symbol || !Number.isFinite(exchangeRate) || exchangeRate <= 0) return null
  return {
    code,
    symbol,
    name: asText(item.name),
    exchangeRate,
    isActive: !(item.isActive === false || item.isActive === 0 || item.isActive === '0'),
    createdAt: toIsoTimestamp(item.createdAt),
    updatedAt: toIsoTimestamp(item.updatedAt),
  }
}

function normalizeAmount(item) {
  const amount = Number(item.amount)
  if (!Number.isFinite(amount)) return null
  const signed = item.kind === 'LIABILITY' && amount > 0 ? -amount : amount
  return roundMoney(signed)
}

function roundMoney(amount) {
  return Math.round(amount * 100) / 100
}

function toIsoTimestamp(value) {
  if (value == null || value === '') return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  const normalized = trimmed.includes('T')
    ? trimmed
    : trimmed.replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/ ([+-])/, '$1')
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function toDateOnly(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : null
}

function createdMillis(value) {
  if (!value) return 0
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? 0 : time
}

function asText(value) {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function fail(message) {
  throw new Error(message)
}
