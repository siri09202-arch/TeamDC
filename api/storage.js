import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

export function createR2Store(env = process.env) {
  const required = ['R2_ENDPOINT', 'R2_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']
  const missing = required.filter((key) => !env[key])

  if (missing.length) {
    throw new Error(`Missing required R2 environment variables: ${missing.join(', ')}`)
  }

  const client = new S3Client({
    endpoint: env.R2_ENDPOINT,
    region: 'auto',
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  })

  return new R2Store(client, env.R2_BUCKET_NAME)
}

export class R2Store {
  constructor(client, bucket) {
    this.client = client
    this.bucket = bucket
  }

  async getBuffer(key) {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      )

      return Buffer.from(await response.Body.transformToByteArray())
    } catch (error) {
      if (error.name === 'NoSuchKey') {
        return null
      }

      throw error
    }
  }

  async getJson(key) {
    const data = await this.getBuffer(key)
    if (!data) return null

    return JSON.parse(data.toString('utf8'))
  }

  async putBuffer(key, data, contentType = 'application/octet-stream') {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    )
  }

  async putJson(key, value) {
    await this.putBuffer(key, Buffer.from(JSON.stringify(value)), 'application/json')
  }

  async delete(key) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }

  async listKeys(prefix) {
    const keys = []
    let continuationToken

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      )

      keys.push(...(response.Contents ?? []).map(({ Key }) => Key).filter(Boolean))
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined
    } while (continuationToken)

    return keys
  }
}
