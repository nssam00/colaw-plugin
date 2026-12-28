// Read generated document list (#print_all -> popupEstablishPrint) for an existing draft without printing.
import { ColawEstablishError, output } from "../lib/errors.mjs";
import { openEstablishPopup, verifyPrintList } from "../lib/steps.mjs";
import * as ui from "../lib/ui.mjs";

export default async function listDocsTool(args) {
  const seq = Number(args.seq);
  const year = Number(args.year || new Date().getFullYear());
  if (!(seq > 0)) {
    throw new ColawEstablishError("COLAW_BAD_ARG", "--seq <casebasicsseq> 가 필요하다");
  }

  const { task, page, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const popupPage = await openEstablishPopup(page, task, { seq, year }, ui);
  try {
    const docs = await verifyPrintList(popupPage, ui);
    output(
      {
        status: "ok",
        office: session.office,
        seq: String(seq),
        year: String(year),
        ...docs,
      },
      args,
    );
  } finally {
    if (!args["keep-open"]) {
      await popupPage.close().catch(() => {});
    }
  }
}
