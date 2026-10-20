import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { SectorSource } from './types.js';

export interface SnapshotObject {
  key: string;
  lastModified?: Date;
  body: Buffer;
}

export type SectorS3 = {
  putObject(input: { bucket: string; key: string; body: Buffer; contentType: string }): Promise<void>;
  getObject(input: { bucket: string; key: string }): Promise<Buffer>;
  listPrefix(input: { bucket: string; prefix: string }): Promise<Array<{ key: string; lastModified?: Date }>>;
};

export function createSectorS3(client: S3Client = new S3Client({})): SectorS3 {
  return {
    async putObject({ bucket, key, body, contentType }) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async getObject({ bucket, key }) {
      const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const bytes = await out.Body?.transformToByteArray();
      if (!bytes) {
        throw new Error(`empty S3 object s3://${bucket}/${key}`);
      }
      return Buffer.from(bytes);
    },
    async listPrefix({ bucket, prefix }) {
      const out = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }),
      );
      return (out.Contents ?? [])
        .filter((obj): obj is { Key: string; LastModified?: Date } => Boolean(obj.Key))
        .map((obj) => ({ key: obj.Key, lastModified: obj.LastModified }));
    },
  };
}

export async function listLatestSnapshot(
  s3: SectorS3,
  bucket: string,
  source: SectorSource,
): Promise<{ key: string; lastModified?: Date } | null> {
  const listed = await s3.listPrefix({
    bucket,
    prefix: `sector-sources/${source}/`,
  });
  if (listed.length === 0) {
    return null;
  }
  listed.sort((a, b) => a.key.localeCompare(b.key));
  return listed[listed.length - 1] ?? null;
}

export async function readLatestSnapshot(
  s3: SectorS3,
  bucket: string,
  source: SectorSource,
): Promise<SnapshotObject | null> {
  const latest = await listLatestSnapshot(s3, bucket, source);
  if (!latest) {
    return null;
  }
  const body = await s3.getObject({ bucket, key: latest.key });
  return { key: latest.key, lastModified: latest.lastModified, body };
}
