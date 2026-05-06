import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import * as bodyParser from 'body-parser';

@Injectable()
export class RawBodyMiddleware implements NestMiddleware {
  private rawParser = bodyParser.raw({ type: '*/*' });

  use(req: Request, res: Response, next: NextFunction) {
    this.rawParser(req, res, (err) => {
      if (err) return next(err);
      // req.body is now a Buffer
      (req as any).rawBody = req.body;
      next();
    });
  }
}
