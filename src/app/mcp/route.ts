import { requestInfo } from "@/server/auth/current";
import { database } from "@/server/db";
import { env } from "@/server/env";
import { handleMcp } from "@/server/mcp/server";

const handle = (request: Request) =>
  handleMcp(request, database(), requestInfo(request.headers), env().APP_URL);

export { handle as DELETE, handle as GET, handle as POST };
