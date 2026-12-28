import { getCatalogSummary } from "../lib/catalog.mjs";
import { printJson } from "../lib/errors.mjs";

export default async function catalogTool(opts = {}) {
  const summary = getCatalogSummary();
  if (opts.md) {
    const lines = [
      "# colaw-realestate 카탈로그",
      "",
      `- **선택자 검증 상태**: \`${summary.selectorVerification}\``,
      "",
      "## 등기 유형",
      "",
      "| 키 | 라벨 | 주차 | 이슈 | 활성 | 계산코드 | 비고 |",
      "|---|---|---:|---|---|---|---|",
      ...summary.types.map((t) => `| \`${t.key}\` | ${t.label} | ${t.week} | ${t.issue} | ${t.active ? "활성" : "예약"} | \`${t.colawCalcCode}\` | ${t.description} |`),
      "",
      "## eForm 4탭",
      "",
      ...summary.steps.map((s) => `${s.order}. **${s.label}** (\`${s.path}\`)`),
      "",
      "## F2007 법정 공과금 요율(참고)",
      "",
      `- 등록면허세: 건×부동산당 ${summary.statutoryRatesF2007.registrationLicenseTaxPerUnit.toLocaleString("en-US")}원`,
      `- 지방교육세: 등록면허세의 ${summary.statutoryRatesF2007.localEducationTaxRate * 100}%`,
      `- 등기신청수수료: 전자 ${summary.statutoryRatesF2007.filingFees["전자"].toLocaleString("en-US")}원 / 이폼 ${summary.statutoryRatesF2007.filingFees["이폼"].toLocaleString("en-US")}원 / 서면 ${summary.statutoryRatesF2007.filingFees["서면"].toLocaleString("en-US")}원`,
      "",
      "## F2001 법정 공과금·채권 요율(참고)",
      "",
      `- 등록면허세: 채권최고액의 ${summary.statutoryRatesF2001.registrationLicenseTaxRate * 100}% (최저 ${summary.statutoryRatesF2001.minRegistrationLicenseTax.toLocaleString("en-US")}원, 농업인 50% 감면, 10원 미만 버림)`,
      `- 지방교육세: 등록면허세의 ${summary.statutoryRatesF2001.localEducationTaxRate * 100}% (10원 미만 버림)`,
      `- 국민주택채권: 채권최고액의 ${summary.statutoryRatesF2001.housingBondRate * 100}% (${summary.statutoryRatesF2001.housingBondMinThreshold.toLocaleString("en-US")}원 미만 면제, 1만원 단위 반올림, 상한 ${summary.statutoryRatesF2001.housingBondCap.toLocaleString("en-US")}원)`,
      `- 등기신청수수료: 전자 ${summary.statutoryRatesF2001.filingFees["전자"].toLocaleString("en-US")}원 / 이폼 ${summary.statutoryRatesF2001.filingFees["이폼"].toLocaleString("en-US")}원 / 서면 ${summary.statutoryRatesF2001.filingFees["서면"].toLocaleString("en-US")}원 (표시변경 가산 ${summary.statutoryRatesF2001.nameChangeFilingFees["전자"].toLocaleString("en-US")}/${summary.statutoryRatesF2001.nameChangeFilingFees["이폼"].toLocaleString("en-US")}/${summary.statutoryRatesF2001.nameChangeFilingFees["서면"].toLocaleString("en-US")}원)`,
      "",
      "## F1015 / F1003 소유권이전(매매) 법정 세율·수수료(참고)",
      "",
      "- 주택(F1015): 6억 이하 1% / 6~9억 1~3% 비례산식 / 9억 초과 3% (중과 8%/12%, 교육세 10%/0.4%, 농특세 85㎡ 초과 0.2%·중과 0.6%/1.0%)",
      "- 비주택·토지(F1003): 취득세 4%·교육세 0.4%·농특세 0.2% / 농지: 3%·0.2%·0.2%",
      "- 수입인지(인지세): 1천만~3천만 2만 / ~5천만 4만 / ~1억 7만(주택 1억 이하 비과세) / ~10억 15만 / 10억 초과 35만",
      `- 등기신청수수료: 전자 ${summary.statutoryRatesSale.filingFees["전자"].toLocaleString("en-US")}원 / 이폼 ${summary.statutoryRatesSale.filingFees["이폼"].toLocaleString("en-US")}원 / 서면 ${summary.statutoryRatesSale.filingFees["서면"].toLocaleString("en-US")}원`,
      "- 국민주택채권: 주택도시기금법 시행령 별표1 부표 15호 구간표(1만원 단위 반올림; 할인 본인부담금은 colaw 화면 계산)",
    ];
    process.stdout.write(`${lines.join("\n")}\n`);
    return summary;
  }
  printJson(summary);
  return summary;
}
