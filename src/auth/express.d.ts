import type { JwtUserPayload } from './jwt-auth.guard';

declare global {
  namespace Express {
    interface Request {
      user?: JwtUserPayload;
    }
  }
}
