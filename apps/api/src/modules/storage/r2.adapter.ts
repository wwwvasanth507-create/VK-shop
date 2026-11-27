import { Injectable } from '@nestjs/common';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface R2Credentials {
  endpoint: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface R2ListedObject {
  key: string;
  size: number;
  etag?: string;
}

export interface R2HeadResult {
  contentLength: number;
  contentType?: string;
  etag?: string;
}

export const R2_ADAPTER = Symbol('R2_ADAPTER');

export interface IR2Adapter {
  headBucket(creds: R2Credentials): Promise<void>;
  putObject(creds: R2Credentials, key: string, body: Buffer, contentType: string): Promise<{ etag?: string }>;
  getObject(creds: R2Credentials, key: string): Promise<Buffer>;
  headObject(creds: R2Credentials, key: string): Promise<R2HeadResult>;
  deleteObject(creds: R2Credentials, key: string): Promise<void>;
  copyObject(source: R2Credentials, destination: R2Credentials, key: string): Promise<{ etag?: string }>;
  listObjects(creds: R2Credentials, prefix?: string): Promise<R2ListedObject[]>;
  getSignedPutUrl(creds: R2Credentials, key: string, contentType: string, expiresInSeconds: number): Promise<string>;
  getSignedGetUrl(creds: R2Credentials, key: string, expiresInSeconds: number): Promise<string>;
  createMultipartUpload(creds: R2Credentials, key: string, contentType: string): Promise<string>;
  getSignedPartUrl(creds: R2Credentials, key: string, uploadId: string, partNumber: number, expiresInSeconds: number): Promise<string>;
  completeMultipartUpload(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    parts: Array<{ partNumber: number; etag: string }>,
  ): Promise<{ etag?: string }>;
  abortMultipartUpload(creds: R2Credentials, key: string, uploadId: string): Promise<void>;
}

@Injectable()
export class AwsSdkR2Adapter implements IR2Adapter {
  private createClient(creds: R2Credentials): S3Client {
    return new S3Client({
      region: 'auto',
      endpoint: creds.endpoint,
      credentials: {
        accessKeyId: creds.accessKeyId,
        secretAccessKey: creds.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }

  async headBucket(creds: R2Credentials): Promise<void> {
    const client = this.createClient(creds);
    await client.send(new HeadBucketCommand({ Bucket: creds.bucketName }));
  }

  async putObject(
    creds: R2Credentials,
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<{ etag?: string }> {
    const client = this.createClient(creds);
    const res = await client.send(
      new PutObjectCommand({
        Bucket: creds.bucketName,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
    return { etag: res.ETag?.replace(/"/g, '') };
  }

  async getObject(creds: R2Credentials, key: string): Promise<Buffer> {
    const client = this.createClient(creds);
    const res = await client.send(
      new GetObjectCommand({ Bucket: creds.bucketName, Key: key }),
    );
    const chunks: Uint8Array[] = [];
    if (res.Body) {
      for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
    }
    return Buffer.concat(chunks);
  }

  async headObject(creds: R2Credentials, key: string): Promise<R2HeadResult> {
    const client = this.createClient(creds);
    const res = await client.send(
      new HeadObjectCommand({ Bucket: creds.bucketName, Key: key }),
    );
    return {
      contentLength: res.ContentLength ?? 0,
      contentType: res.ContentType,
      etag: res.ETag?.replace(/"/g, ''),
    };
  }

  async deleteObject(creds: R2Credentials, key: string): Promise<void> {
    const client = this.createClient(creds);
    await client.send(
      new DeleteObjectCommand({ Bucket: creds.bucketName, Key: key }),
    );
  }

  async copyObject(
    source: R2Credentials,
    destination: R2Credentials,
    key: string,
  ): Promise<{ etag?: string }> {
    // If same endpoint & account, CopyObject works; across Cloudflare accounts stream get -> put safely
    if (source.endpoint === destination.endpoint) {
      const client = this.createClient(destination);
      const res = await client.send(
        new CopyObjectCommand({
          Bucket: destination.bucketName,
          CopySource: `${source.bucketName}/${key}`,
          Key: key,
        }),
      );
      return { etag: res.CopyObjectResult?.ETag?.replace(/"/g, '') };
    }
    const head = await this.headObject(source, key);
    const data = await this.getObject(source, key);
    return this.putObject(destination, key, data, head.contentType || 'application/octet-stream');
  }

  async listObjects(creds: R2Credentials, prefix?: string): Promise<R2ListedObject[]> {
    const client = this.createClient(creds);
    const items: R2ListedObject[] = [];
    let continuationToken: string | undefined;

    do {
      const res = await client.send(
        new ListObjectsV2Command({
          Bucket: creds.bucketName,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key) {
          items.push({
            key: obj.Key,
            size: obj.Size ?? 0,
            etag: obj.ETag?.replace(/"/g, ''),
          });
        }
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);

    return items;
  }

  async getSignedPutUrl(
    creds: R2Credentials,
    key: string,
    contentType: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const client = this.createClient(creds);
    return getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: creds.bucketName,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async getSignedGetUrl(
    creds: R2Credentials,
    key: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const client = this.createClient(creds);
    return getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: creds.bucketName, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  }

  async createMultipartUpload(
    creds: R2Credentials,
    key: string,
    contentType: string,
  ): Promise<string> {
    const client = this.createClient(creds);
    const res = await client.send(
      new CreateMultipartUploadCommand({
        Bucket: creds.bucketName,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!res.UploadId) {
      throw new Error('R2 did not return multipart UploadId');
    }
    return res.UploadId;
  }

  async getSignedPartUrl(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds: number,
  ): Promise<string> {
    const client = this.createClient(creds);
    return getSignedUrl(
      client,
      new UploadPartCommand({
        Bucket: creds.bucketName,
        Key: key,
        UploadId: uploadId,
        PartNumber: partNumber,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async completeMultipartUpload(
    creds: R2Credentials,
    key: string,
    uploadId: string,
    parts: Array<{ partNumber: number; etag: string }>,
  ): Promise<{ etag?: string }> {
    const client = this.createClient(creds);
    const res = await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: creds.bucketName,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: parts
            .sort((a, b) => a.partNumber - b.partNumber)
            .map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
        },
      }),
    );
    return { etag: res.ETag?.replace(/"/g, '') };
  }

  async abortMultipartUpload(creds: R2Credentials, key: string, uploadId: string): Promise<void> {
    const client = this.createClient(creds);
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: creds.bucketName,
        Key: key,
        UploadId: uploadId,
      }),
    );
  }
}
