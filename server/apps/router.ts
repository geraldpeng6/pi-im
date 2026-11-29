import { Router, type NextFunction, type Request, type Response } from "express";
import { AppError, type AppsService } from "./service.ts";

const ID_RE = /^[a-z][a-z0-9-]{1,32}$/;

function fail(res: Response, error: AppError) {
  res.status(error.status).json({ ok: false, error: { code: error.code, message: error.message } });
}

function guard(action: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await action(req));
    } catch (error) {
      if (error instanceof AppError) return fail(res, error);
      next(error);
    }
  };
}

function idOf(req: Request): string {
  const id = String(req.params.id ?? "");
  if (!ID_RE.test(id)) throw new AppError("not_found", `Unknown app "${id}".`, 404);
  return id;
}

/** Mount after the JSON body parser; bearer auth is applied by the server. */
export function appsRouter(service: AppsService): Router {
  const router = Router();

  router.get("/v1/apps", guard(async (req) => service.list(req.hostname)));

  router.post("/v1/apps/:id/install", guard(async (req) => ({ ok: true, app: await service.install(idOf(req)) })));

  router.post("/v1/apps/:id/start", guard(async (req) => ({ ok: true, app: await service.start(idOf(req)) })));

  router.post("/v1/apps/:id/stop", guard(async (req) => ({ ok: true, app: await service.stop(idOf(req)) })));

  router.delete("/v1/apps/:id", guard(async (req) => {
    await service.remove(idOf(req), req.query.data === "1");
    return { ok: true };
  }));

  router.get("/v1/apps/:id/logs", guard(async (req) => ({ ok: true, logs: await service.logs(idOf(req), Number(req.query.tail ?? 200)) })));

  router.get("/v1/apps/:id/status", guard(async (req) => ({ ok: true, app: service.get(idOf(req)) })));

  return router;
}
