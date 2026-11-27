import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from './prisma/prisma.service';
import { CryptoService } from './crypto/crypto.service';

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [PrismaService, CryptoService],
  exports: [PrismaService, CryptoService, JwtModule],
})
export class CoreModule {}
