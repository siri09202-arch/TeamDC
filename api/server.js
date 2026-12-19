import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import express from 'express'
import multer from 'multer'
import { Sonolus } from '@sonolus/express'

import { createSession, parseAllowedUserIds, readSession } from './auth.js'
import { createR2Store } from './storage.js'

const API_DIRECTORY = dirname(fileURLToPath(import.meta.url))
const DEFAULT_SONOLUS_DIRECTORY = resolve(API_DIRECTORY, '../sonolus')
const HASH_PATTERN = /^[a-f0-9]{40}$/
const NAME_PATTERN = /^[A-Za-z0-9._-]{1,128}$/
const MAX_UPLOAD_FILE_SIZE = 32 * 1024 * 1024
const PENDING_LIFETIME_MS = 60 * 60 * 1000
const REQUIRED_FILES = ['cover', 'bgm', 'data']
const OPTIONAL_FILES = ['preview']

const levelForm = {
  upload: {
    title: 'Post a chart',
    requireConfirmation: true,
    options: {
      title: {
        name: 'Chart title',
        required: true,
        type: 'text',
        placeholder: 'Enter the chart title',
        def: '',
        limit: 100,
        shortcuts: [],
      },
      artists: {
        name: 'Artist',
        required: true,
        type: 'text',
        placeholder: 'Enter the artist name',
        def: '',
        limit: 100,
        shortcuts: [],
      },
      cover: {
        name: 'Cover',
        required: true,
        type: 'file',
        def: '',
        validation: { type: 'levelCover' },
      },
      bgm: {
        name: 'Music',
        required: true,
        type: 'file',
        def: '',
        validation: { type: 'levelBgm' },
      },
      preview: {
        name: 'Preview',
        required: false,
        type: 'file',
        def: '',
        validation: { type: 'levelPreview' },
      },
      data: {
        name: 'Chart data',
        required: true,
        type: 'file',
        def: '',
        validation: { type: 'levelData' },
      },
    },
  },
}

export function createServer({ env = process.env, store, sonolusDirectory = DEFAULT_SONOLUS_DIRECTORY }) {
  const allowedUserIds = parseAllowedUserIds(env.SONOLUS_ALLOWED_USER_IDS ?? '')
  const sessionSecret = env.SESSION_SECRET

  if (!sessionSecret || Buffer.byteLength(sessionSecret) < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 bytes.')
  }

  if (!store) {
    throw new Error('An R2-compatible storage adapter is required.')
  }

  const address = (env.SONOLUS_ADDRESS || env.RENDER_EXTERNAL_URL || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  )
  const template = JSON.parse(
    readFileSync(join(sonolusDirectory, 'levels/UnCh-334e2d71b0d64ff3af76869871d9af1d'), 'utf8'),
  )
  const staticLevelList = JSON.parse(readFileSync(join(sonolusDirectory, 'levels/list'), 'utf8'))
  const sonolus = new Sonolus({
    address,
    upload: {
      maxCount: 4,
      options: {
        storage: multer.memoryStorage(),
        limits: {
          fileSize: MAX_UPLOAD_FILE_SIZE,
          files: 4,
          fields: 8,
        },
      },
    },
    level: { creates: levelForm },
  })
  sonolus.title = 'TeamDC'
  sonolus.description = 'TeamDC charts with community uploads.'

  sonolus.authenticateHandler = async ({ userProfile }) => {
    const result = createSession(userProfile, sessionSecret, allowedUserIds)
    if (!result) return [401, 'This Sonolus account is not allowed to post to TeamDC.']
    return result
  }

  sonolus.level.createHandler = async ({ session, value }) => {
    const claims = readSession(session, sessionSecret, allowedUserIds)
    if (!claims) return [401, 'Authenticate with an allowed TeamDC account before posting.']

    const { title, artists } = value.options
    if (!isValidText(title) || !isValidText(artists)) {
      return [400, 'A chart title and artist name are required.']
    }

    const hashes = {}
    for (const field of REQUIRED_FILES) {
      const hash = value.options[field]
      if (!HASH_PATTERN.test(hash)) return [400, `A valid ${field} file is required.`]
      hashes[field] = hash
    }
    for (const field of OPTIONAL_FILES) {
      const hash = value.options[field]
      if (hash) {
        if (!HASH_PATTERN.test(hash)) return [400, `The ${field} file hash is invalid.`]
        hashes[field] = hash
      }
    }

    const key = randomUUID()
    const name = `TeamDC-${key}`
    await store.putJson(`pending/${key}.json`, {
      key,
      name,
      userId: claims.userId,
      title: title.trim(),
      artists: artists.trim(),
      handle: claims.handle,
      hashes,
      createdAt: Date.now(),
    })

    return { key, hashes: [...new Set(Object.values(hashes))] }
  }

  sonolus.level.preUploadHandler = async ({ session, key }) => {
    const pending = await getAuthorizedPending(store, key, session, sessionSecret, allowedUserIds)
    if (!pending) return [400, 'The upload request is missing, expired, or not authorized.']
    return true
  }

  sonolus.level.uploadHandler = async ({ session, key, files }) => {
    const pending = await getAuthorizedPending(store, key, session, sessionSecret, allowedUserIds)
    if (!pending) return [400, 'The upload request is missing, expired, or not authorized.']

    const expectedHashes = [...new Set(Object.values(pending.hashes))].sort()
    const uploadedHashes = files.map(({ originalname }) => originalname).sort()
    if (
      uploadedHashes.length !== expectedHashes.length ||
      uploadedHashes.some((hash, index) => hash !== expectedHashes[index])
    ) {
      return [400, 'The uploaded files do not match the files declared for this chart.']
    }

    for (const file of files) {
      if (createHash('sha1').update(file.buffer).digest('hex') !== file.originalname) {
        return [400, `The uploaded file ${file.originalname} failed its SHA-1 check.`]
      }
    }

    for (const file of files) {
      await store.putBuffer(
        `repository/${file.originalname}`,
        file.buffer,
        file.mimetype || 'application/octet-stream',
      )
    }

    const srl = (hash) => ({ hash, url: `/sonolus/repository/${hash}` })
    const item = {
      name: pending.name,
      source: address,
      version: 1,
      rating: 0,
      title: pending.title,
      artists: pending.artists,
      author: pending.handle,
      authorUser: {
        name: pending.userId,
        title: pending.handle,
        handle: pending.handle,
        tags: [],
      },
      tags: [],
      engine: template.item.engine,
      useSkin: template.item.useSkin,
      useBackground: template.item.useBackground,
      useEffect: template.item.useEffect,
      useParticle: template.item.useParticle,
      cover: srl(pending.hashes.cover),
      bgm: srl(pending.hashes.bgm),
      data: srl(pending.hashes.data),
    }
    if (pending.hashes.preview) item.preview = srl(pending.hashes.preview)

    const detail = {
      item,
      description: '',
      actions: [],
      hasCommunity: false,
      leaderboards: [],
      sections: [],
    }
    await store.putJson(`levels/${pending.name}.json`, {
      createdAt: pending.createdAt,
      detail,
    })
    await store.delete(`pending/${key}.json`)

    return { shouldUpdateInfo: true, shouldNavigateToItem: pending.name }
  }

  const app = express()
  app.disable('x-powered-by')

  app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }))

  app.get('/sonolus/levels/list', async (_req, res, next) => {
    try {
      const records = await getDynamicLevels(store)
      res.json({
        ...staticLevelList,
        pageCount: 1,
        items: [...records.map(({ detail }) => detail.item), ...staticLevelList.items],
      })
    } catch (error) {
      next(error)
    }
  })

  app.get('/sonolus/levels/:name', async (req, res, next) => {
    if (req.params.name === 'info') return next()
    if (!NAME_PATTERN.test(req.params.name)) return res.sendStatus(404)

    try {
      const record = await store.getJson(`levels/${req.params.name}.json`)
      if (record) return res.json(record.detail)
      return res.sendFile(join(sonolusDirectory, 'levels', req.params.name), (error) => {
        if (!error) return
        if (error.code === 'ENOENT') return res.sendStatus(404)
        next(error)
      })
    } catch (error) {
      next(error)
    }
  })

  app.get('/sonolus/repository/:hash', async (req, res, next) => {
    if (!HASH_PATTERN.test(req.params.hash)) return res.sendStatus(404)

    try {
      const data = await store.getBuffer(`repository/${req.params.hash}`)
      if (data) return res.type('application/octet-stream').send(data)
      return res.sendFile(join(sonolusDirectory, 'repository', req.params.hash), (error) => {
        if (!error) return
        if (error.code === 'ENOENT') return res.sendStatus(404)
        next(error)
      })
    } catch (error) {
      next(error)
    }
  })

  const staticSonolusFiles = express.static(sonolusDirectory, {
    fallthrough: true,
    setHeaders(res) {
      res.type('application/json')
    },
  })
  app.use('/sonolus', (req, res, next) => {
    if (req.path === '/info' || req.path === '/levels/info') return next()
    return staticSonolusFiles(req, res, next)
  })
  app.use(sonolus.router)

  app.use((error, _req, res, _next) => {
    console.error(error)
    if (res.headersSent) return
    res.status(500).json({ message: 'The TeamDC server could not complete this request.' })
  })

  return { app, sonolus }
}

async function getDynamicLevels(store) {
  const keys = await store.listKeys('levels/')
  const records = await Promise.all(keys.map((key) => store.getJson(key)))

  return records
    .filter((record) => record?.detail?.item)
    .sort((a, b) => b.createdAt - a.createdAt)
}

async function getAuthorizedPending(store, key, session, secret, allowedUserIds) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    return
  }

  const claims = readSession(session, secret, allowedUserIds)
  if (!claims) return

  const pending = await store.getJson(`pending/${key}.json`)
  if (!pending) return
  if (pending.createdAt + PENDING_LIFETIME_MS <= Date.now()) {
    await store.delete(`pending/${key}.json`)
    return
  }
  if (pending.userId !== claims.userId) return

  return pending
}

function isValidText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 100
}

async function start() {
  const store = createR2Store()
  const { app } = createServer({ store })
  const port = Number(process.env.PORT ?? 3000)
  app.listen(port, '0.0.0.0', () => {
    console.log(`TeamDC Sonolus API listening on port ${port}`)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  start().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
