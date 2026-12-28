import { maskPii, printJson } from "../lib/errors.mjs";
import { writePrivateLocalFile } from "../lib/fs-safe.mjs";
import { runRealEstatePreflight } from "../lib/preflight.mjs";
import { extractCommonOptions, loadCombinedInputs } from "./_input.mjs";

export default async function costPayloadTool(opts = {}) {
  const raw = await loadCombinedInputs(opts);
  const common = extractCommonOptions(opts);
  const plan = await runRealEstatePreflight(raw, { ...common, stateless: true });
  const payload = plan.costCalcPayload;

  if (typeof opts.output === "string" && opts.output) {
    await writePrivateLocalFile(opts.output, `${JSON.stringify(maskPii(payload), null, 2)}\n`, { label: "--output" });
  }

  if (opts.md) {
    const r = plan.costCalc.referenceEstimate;
    if (plan.regType === "ownership_transfer_sale") {
      process.stdout.write(
        `# colaw-calc ${plan.costCalc.code} 연계 페이로드\n\n- **caseName**: ${payload.draft.caseName}\n- **매매대금 / 제출형태**: ${payload.input.salePrice.toLocaleString("en-US")}원 / ${payload.input.submitMethod}\n- **참고 공과금 합계(채권·등본 제외)**: ${r.totalWithoutCertFee.toLocaleString("en-US")}원 (취득세 ${r.acquisitionTax.toLocaleString("en-US")}원 + 지방교육세 ${r.localEducationTax.toLocaleString("en-US")}원 + 농특세 ${r.ruralSpecialTax.toLocaleString("en-US")}원 + 인지세 ${r.stampDuty.toLocaleString("en-US")}원 + 수수료 ${r.courtFee.toLocaleString("en-US")}원)\n- **국민주택채권 법정 매입액(${payload.input.bondMethod})**: ${r.housingBondPurchaseAmount.toLocaleString("en-US")}원 (할인 본인부담금은 colaw ${plan.costCalc.code} 계산)\n`,
      );
    } else if (plan.regType === "mortgage_setup") {
      process.stdout.write(
        `# colaw-calc F2001 연계 페이로드\n\n- **caseName**: ${payload.draft.caseName}\n- **채권최고액 / 부동산 수 / 등본**: ${payload.input.bondMaxAmount.toLocaleString("en-US")}원 / ${payload.input.propertyCount} / ${payload.input.certCount} (${payload.input.submitMethod})\n- **참고 공과금 합계(채권·등본 제외)**: ${r.totalWithoutCertFee.toLocaleString("en-US")}원 (등록면허세 ${r.registrationLicenseTax.toLocaleString("en-US")}원 + 지방교육세 ${r.localEducationTax.toLocaleString("en-US")}원 + 수수료 ${r.courtFee.toLocaleString("en-US")}원)\n- **국민주택채권 법정 매입액(${payload.input.bondMethod})**: ${r.housingBondPurchaseAmount.toLocaleString("en-US")}원 (할인 본인부담금은 colaw F2001 계산)\n`,
      );
    } else {
      process.stdout.write(
        `# colaw-calc F2007 연계 페이로드\n\n- **caseName**: ${payload.draft.caseName}\n- **말소 건수 / 부동산 수 / 등본**: ${payload.input.mortgageCount} / ${payload.input.propertyCount} / ${payload.input.certCount} (${payload.input.submitMethod})\n- **참고 합계(등본 제외)**: ${r.totalWithoutCertFee.toLocaleString("en-US")}원 (등록면허세 ${r.registrationLicenseTax.toLocaleString("en-US")}원 + 지방교육세 ${r.localEducationTax.toLocaleString("en-US")}원 + 수수료 ${r.courtFee.toLocaleString("en-US")}원)\n`,
      );
    }
  } else {
    printJson(payload);
  }
  return payload;
}
