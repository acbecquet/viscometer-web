import type { Env } from "../../../../shared/env";
import { handleDelete } from "../../../../shared/handlers/videos/delete";
export const onRequestDelete = (ctx: { env: Env; params: { id: string } }) => handleDelete(ctx.env, ctx.params.id);
