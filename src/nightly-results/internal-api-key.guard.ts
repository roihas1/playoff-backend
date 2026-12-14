import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';

@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const fromConfig = this.configService.get<string>('INTERNAL_JOBS_API_KEY');
    const expected = String(
      fromConfig ?? process.env.INTERNAL_JOBS_API_KEY ?? '',
    ).trim();
    if (!expected) {
      throw new UnauthorizedException(
        'Internal jobs API key is not configured',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const provided = String(request.headers['x-api-key'] ?? '').trim();
    if (!provided) {
      throw new UnauthorizedException('Missing X-API-Key header');
    }

    const expectedBuf = Buffer.from(expected);
    const providedBuf = Buffer.from(provided);
    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException('Invalid X-API-Key');
    }

    return true;
  }
}
