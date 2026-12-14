import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { json, urlencoded } from 'express';
import { TransformInterceptor } from './transform.interceptor';
import { UnauthorizedExceptionFilter } from './filters/unauthorizedException.Filter';
import { AppLogger } from './logging/logger.service';
import * as crypto from 'crypto';
import * as compression from 'compression';

async function bootstrap() {
  // bodyParser false so we can raise the JSON limit for ESPN nightly payloads.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  const logger = app.get(AppLogger);
  const allowedOrigins = [
    ...new Set(
      [
        process.env.FRONTEND_URL,
        'http://localhost:5173',
        'http://localhost:5174',
      ].filter(Boolean),
    ),
  ];
  app.enableCors({
    origin: allowedOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  Object.defineProperty(global, 'crypto', {
    value: crypto,
  });
  app.use(json({ limit: '5mb' }));
  app.use(urlencoded({ extended: true, limit: '5mb' }));
  app.use(compression());
  app.useLogger(logger);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new UnauthorizedExceptionFilter());
  const port = 3000;
  await app.listen(port, '0.0.0.0');
  // logger.log(process.env.FRONTEND_URL +"hello", 'Main');

  logger.log(`Application listening on port ${port}`, 'Main');
}
bootstrap();
