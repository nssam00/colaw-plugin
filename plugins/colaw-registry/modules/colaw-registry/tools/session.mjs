// Check colaw session status without auto-login.
import { output } from "../lib/errors.mjs";
import { openColaw } from "../lib/ui.mjs";

export default async function sessionTool(args) {
  const { task, session } = await openColaw({ takeover: Boolean(args.takeover) });
  output({ status: "alive", spaceId: task.spaceId, ...session }, args);
}
