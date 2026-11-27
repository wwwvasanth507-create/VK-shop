import * as crypto from 'node:crypto';
import {
  IR2Adapter,
  R2Credentials,
  R2HeadResult,
  R2ListedObject,
} from '../../src/modules/storage/r2.adapter';

interface StoredObj {
  body: Buffer;
  contentType: string;
  etag: string;
}

export class InMemoryR2Adapter implements IR2Adapter {
  public readonly buckets = new Map<string, Map<string, StoredObj>>();
  private readonly multiparts = new Map<
    string,
    { bucketName: string; key: string; contentType: string; parts: Map<number, Buffer> }
  >();
  public unreachableBuckets = new Set<string>();

  private getBucket(bucketName: string): Map<string, StoredObj> {
    if (this.unreachableBuckets.has(bucketName)) {
      throw new Error(`Bucket ${bucketName} unreachable`);
    }
    let map = this.buckets.get(bucketName);
    if (!map) {
      map = new Map();
      this.buckets.set(bucketName, map);
    }
    return map;
  }

  async headBucket(creds: R2Credentials): Promise<void> {
    this.getBucket(creds.bucketName);
  }

  async putObject(
    creds: R2Credentials,
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<{ etag?: string }> {
    const bucket = this.getBucket(creds.bucketName);
    const etag = crypto.createHash('md5').update(body).digest('hex');
    bucket.set(key, { body: Buffer.from(body), contentType, etag });
    return { etag };
  }

  async getObject(creds: R2Credentials, key: string): Promise<Buffer> {
    const bucket = this.getBucket(creds.bucketName);
    const obj = bucket.get(key);
    if (!obj) throw new Error(`NoSuchKey: ${key}`);
    return Buffer.from(obj.body);
  }

  async headObject(creds: R2Credentials, key: string): Promise<R2HeadResult> {
    const bucket = this.getBucket(creds.bucketName);
    const obj = bucket.get(key);
    if (!obj) throw new Error(`NotFound: ${key}`);
    return {
      contentLength: obj.body.length,
      contentType: obj.contentType,
      etag: obj.etag,
    };
  }

  async deleteObject(creds: R2Credentials, key: string): Promise<void> {
    const bucket = this.getBucket(creds.bucketName);
    bucket.delete(key);
  }

  async copyObject(
    source: R2Credentials,
    destination: R2Credentials,
    key: string,
  ): Promise<{ etag?: string }> {
    const data = await this.getObject(source, key);
    const head = await this.headObject(source, key);
    return this.putObject(destination, key, data, head.contentType || 'application/octet-stream');
  }

  async listObjects(creds: R2Credentials, prefix?: string): Promise<R2ListedObject[]> {
    const bucket = this.getBucket(creds.bucketName);
    const out: R2ListedObject[] = [];
    for (const [key, obj] of bucket.entries()) {
      if (!prefix || key.startsWith(prefix)) {
        out.push({ key, size: obj.body.length, etag: obj.etag });
      }
    }
    return out;
  }

  async getSignedPutUrl(
    creds: R2Credentials,
    key: string,
    _contentType: string,
    expiresInSeconds: number,
  ): Promise<string> {
    return `${creds.endpoint}/${creds.bucketName}/${key}?X-Amz-Expires=${expiresInSeconds}&sig=put`;
  }

  async getSignedGetUrl(
    creds: R2Credentials,
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    return `${creds.endpoint}/${creds.bucketName}/${key}?X-Amz-Expires=${expiresInSeconds}&sig=get`;
  }

  async createMultipartUpload(
    creds: R2Credentials,
    key: string,
    contentType: string,
  ): Promise<string> {
    this.getBucket(creds.bucketName);
    const uploadId = crypto.randomUUID();
    this.multiparts.set(uploadId, {
      bucketName: creds.bucketName,
      key,
      contentType,
      parts: new Map(),
    });
    return uploadId;
  }

  async getSignedPartUrl(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string> {
    return `${creds.endpoint}/${creds.bucketName}/${key}?uploadId=${uploadId}&partNumber=${partNumber}&X-Amz-Expires=${expiresInSeconds}`;
  }

  async completeMultipartUpload(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    parts: Array<{ partNumber: number; etag: string }>,
  ): Promise<{ etag?: string }> {
    const session = this.multiparts.get(uploadId);
    const buffers = parts
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((p) => session?.parts.get(p.partNumber) ?? Buffer.from('part'));
    const combined = Buffer.concat(buffers);
    this.multiparts.delete(uploadId);
    return this.putObject(creds, key, combined, session?.contentType || 'application/octet-stream');
  }

  async abortMultipartUpload(_creds: R2Credentials, _key: string, uploadId: string): Promise<void> {
    this.multiparts.delete(uploadId);
  }
}
