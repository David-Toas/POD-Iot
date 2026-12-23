import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { z } from 'zod';

export function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new BadRequestException({
    message: 'Validation failed',
    details: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
}

const CODES: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED', 500: 'INTERNAL_ERROR',
};

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(error: any, host: ArgumentsHost) {
    const status: number = error instanceof HttpException ? error.getStatus() : error?.status ?? 500;
    const body: any = error instanceof HttpException ? error.getResponse() : {};
    // Log name, code and stack frames only: messages can echo payload data.
    if (status >= 500) {
      this.logger.error(`${error?.name} ${error?.code ?? ''}\n${error?.stack?.split('\n').filter((l: string) => l.startsWith('    at ')).slice(0, 5).join('\n')}`);
    }
    const message = status >= 500 ? 'Unexpected error' : body.message ?? (typeof body === 'string' ? body : 'Request failed');
    host.switchToHttp().getResponse().status(status).json({
      error: { code: CODES[status] ?? 'ERROR', message, ...(body.details && { details: body.details }) },
    });
  }
}
