import { Controller, ForbiddenException, Get, NotFoundException, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request, Response } from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Public } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';

@ApiExcludeController()
@Controller('media')
export class LocalMediaController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('*')
  async servePublicMedia(@Req() req: Request, @Res() res: Response) {
    // Path after /api/v1/media/ or /media/
    const marker = '/media/';
    const idx = req.path.indexOf(marker);
    if (idx === -1) throw new NotFoundException();
    const objectKey = decodeURIComponent(req.path.slice(idx + marker.length));

    if (!objectKey || objectKey.includes('..') || objectKey.includes('/documents/')) {
      throw new ForbiddenException('Private media cannot be accessed publicly');
    }

    const obj = await this.prisma.storageObject.findUnique({
      where: { objectKey },
      include: { bucket: true },
    });
    if (!obj || obj.deletedAt || obj.visibility !== 'PUBLIC') {
      throw new NotFoundException('Media object not found');
    }

    const rootDir = path.resolve(process.cwd(), '../../.vkshop-data/r2-local');
    const safeBucket = obj.bucket.bucketName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = path.join(rootDir, safeBucket, objectKey);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Media file not found on disk');
    }

    res.setHeader('Content-Type', obj.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.sendFile(filePath);
  }
}
