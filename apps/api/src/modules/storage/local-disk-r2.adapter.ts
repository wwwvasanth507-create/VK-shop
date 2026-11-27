import { Injectable } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { IR2Adapter, R2Credentials, R2HeadResult, R2ListedObject } from './r2.adapter';

/**
 * Local disk implementation of IR2Adapter used ONLY when R2_STORAGE_DRIVER=local
 * (e.g. running the full platform on a developer laptop without live Cloudflare R2 credentials).
 */
@Injectable()
export class LocalDiskR2Adapter implements IR2Adapter {
  private readonly rootDir: string;

  constructor() {
    this.rootDir = path.resolve(process.cwd(), '../../.vkshop-data/r2-local');
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  private bucketDir(bucketName: string): string {
    const safe = bucketName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = path.join(this.rootDir, safe);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private objectPath(bucketName: string, key: string): string {
    const cleanKey = key.replace(/\.\./g, '').replace(/^\/+/, '');
    const full = path.join(this.bucketDir(bucketName), cleanKey);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    return full;
  }

  async headBucket(creds: R2Credentials): Promise<void> {
    this.bucketDir(creds.bucketName);
  }

  async putObject(
    creds: R2Credentials,
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<{ etag?: string }> {
    const p = this.objectPath(creds.bucketName, key);
    fs.writeFileSync(p, body);
    fs.writeFileSync(`${p}.meta.json`, JSON.stringify({ contentType }));
    const etag = crypto.createHash('md5').update(body).digest('hex');
    return { etag };
  }

  async getObject(creds: R2Credentials, key: string): Promise<Buffer> {
    const p = this.objectPath(creds.bucketName, key);
    return fs.readFileSync(p);
  }

  async headObject(creds: R2Credentials, key: string): Promise<R2HeadResult> {
    const p = this.objectPath(creds.bucketName, key);
    const stat = fs.statSync(p);
    let contentType = 'application/octet-stream';
    if (fs.existsSync(`${p}.meta.json`)) {
      const meta = JSON.parse(fs.readFileSync(`${p}.meta.json`, 'utf8')) as { contentType?: string };
      if (meta.contentType) contentType = meta.contentType;
    }
    const etag = crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
    return { contentLength: stat.size, contentType, etag };
  }

  async deleteObject(creds: R2Credentials, key: string): Promise<void> {
    const p = this.objectPath(creds.bucketName, key);
    if (fs.existsSync(p)) fs.unlinkSync(p);
    if (fs.existsSync(`${p}.meta.json`)) fs.unlinkSync(`${p}.meta.json`);
  }

  async copyObject(
    source: R2Credentials,
    destination: R2Credentials,
    key: string,
  ): Promise<{ etag?: string }> {
    const head = await this.headObject(source, key);
    const data = await this.getObject(source, key);
    return this.putObject(destination, key, data, head.contentType || 'application/octet-stream');
  }

  async listObjects(creds: R2Credentials, prefix?: string): Promise<R2ListedObject[]> {
    const base = this.bucketDir(creds.bucketName);
    const out: R2ListedObject[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (!entry.name.endsWith('.meta.json')) {
          const rel = path.relative(base, full).replace(/\\/g, '/');
          if (!prefix || rel.startsWith(prefix)) {
            const data = fs.readFileSync(full);
            out.push({
              key: rel,
              size: data.length,
              etag: crypto.createHash('md5').update(data).digest('hex'),
            });
          }
        }
      }
    };
    walk(base);
    return out;
  }

  async getSignedPutUrl(
    creds: R2Credentials,
    key: string,
    _contentType: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const base = process.env.MEDIA_BASE_URL || 'http://localhost:4000/media';
    return `${base}/${creds.bucketName}/${key}?expires=${expiresInSeconds}`;
  }

  async getSignedGetUrl(
    creds: R2Credentials,
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const base = process.env.MEDIA_BASE_URL || 'http://localhost:4000/media';
    return `${base}/${key}?bucket=${encodeURIComponent(creds.bucketName)}&expires=${expiresInSeconds}`;
  }

  async createMultipartUpload(): Promise<string> {
    return crypto.randomUUID();
  }

  async getSignedPartUrl(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string> {
    return `${creds.endpoint}/${creds.bucketName}/${key}?uploadId=${uploadId}&part=${partNumber}&exp=${expiresInSeconds}`;
  }

  async completeMultipartUpload(
    creds: R2Credentials,
    key: string,
  ): Promise<{ etag?: string }> {
    return this.putObject(creds, key, Buffer.from('multipart-complete'), 'application/octet-stream');
  }

  async abortMultipartUpload(): Promise<void> {
    return;
  }
}
