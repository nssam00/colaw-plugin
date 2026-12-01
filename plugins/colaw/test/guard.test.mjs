// 경로 가드·마스킹 단위 시험(브라우저 없이). 실행: node --test plugins/colaw/test/
import { test } from "node:test";
import assert from "node:assert/strict";
const C = await import(new URL("../lib/colaw.mjs", import.meta.url));

const ok = (p, params, opts) => assert.doesNotThrow(() => C.guardPath(p, params, opts), p);
const denied = (p, params, opts) => assert.throws(() => C.guardPath(p, params, opts), (e) => e.code === "COLAW_DENIED", p);

test("허용 목록의 조회 경로는 통과한다", () => {
  ok("/caseManage/caseMainList");
  ok("/caseManage/caseMainList", {}, { method: "POST" });
  ok("/mainManage/ajaxMainQuickMenuCounts", {}, { method: "POST" });
  ok("/caseManage/popupCaseInfo", { casebasicsseq: "6035337" }, { method: "POST" });
  ok("/clientManage/clientInfo", { client_seq: "5301881" }, { method: "POST" });
  ok("/caseManage/caseBookMainList");
  ok("/myPage/ajaxMyLoginInfoView", {}, { method: "POST", internal: true });
});

test("허용 목록 밖 경로는 이름이 조회처럼 보여도 거부한다", () => {
  for (const p of ["/caseManage/popupCaseCounselList", "/clientManage/ajaxSearchClientDetailInfo", "/boardManage/boardNoticeList",
    "/caseManage/ajaxCaseProc", "/taxManage/ajaxApproveBill", "/caseManage/ajaxSetStatus", "/caseManage/caseAdd", "/x/chgInfo"]) denied(p);
});

test("쓰기·전송 성격 경로는 거부한다", () => {
  for (const p of ["/taxManage/ajaxTaxBillSave", "/cashManage/sendCashNtsMainList", "/clientManage/clientSmsMainList",
    "/trashManage/caseTrashList", "/caseManage/ajaxCompanyExpenseUseUpdate", "/autoIssuanceRegistry/list"]) denied(p, {}, { method: "POST" });
});

test("GET 전용 경로에 POST·다른 메서드는 거부한다", () => {
  denied("/caseManage/caseBookMainList", {}, { method: "POST" });
  denied("/", {}, { method: "POST" });
  denied("/caseManage/caseMainList", {}, { method: "DELETE" });
  denied("/caseManage/caseMainList", {}, { method: "PUT" });
});

test("빈 seq 팝업(작성 폼)은 거부한다", () => {
  denied("/caseManage/popupCaseInfo", { casebasicsseq: "0" }, { method: "POST" });
  denied("/caseManage/popupExpenseView", {}, { method: "POST" });
  denied("/clientManage/clientInfo", { client_seq: "" }, { method: "POST" });
});

test("내부 전용 경로는 call 브리지(internal 아님)에서 거부한다", () => {
  denied("/myPage/ajaxMyLoginInfoView", {}, { method: "POST" });
});

test("상대 경로가 아니면 거부한다", () => {
  for (const p of ["https://colaw.co.kr/", "//evil.example/", "caseManage/caseMainList"])
    assert.throws(() => C.guardPath(p), (e) => e.code === "COLAW_BAD_PATH", p);
});

test("마스킹: 주민번호·연락처·이메일은 가리고 금액·날짜·seq 는 그대로", () => {
  assert.equal(C.maskString("900101-1234567", "주민번호"), "******-*******");
  assert.equal(C.maskString("고객 900101-2234567 연락 010-1234-5678", "비고"), "고객 ******-******* 연락 ***-****-5678");
  assert.equal(C.maskString("010-9876-5432", "휴대폰"), "***-5432");
  assert.equal(C.maskString("01012345678", "소비자신분확인번호"), "***-5678");
  assert.equal(C.maskString("hong@example.com", "이메일"), "h***@example.com");
  for (const v of ["4,500,000,000", "2026-11-25", "6035957", "123-45-67890"]) assert.equal(C.maskString(v, "값"), v);
  assert.deepEqual(C.mask({ 전화: "02-123-4567", rows: [{ 메모: "010 1111 2222" }] }), { 전화: "***-4567", rows: [{ 메모: "***-****-2222" }] });
});
