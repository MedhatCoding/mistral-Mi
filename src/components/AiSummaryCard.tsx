"use client";

/* ملخص فرص اليوم — يطبع الحقول الفعلية المنشورة من Picks Relay */

import { useState } from "react";
import { callAI } from "@/lib/ai";
import { RAW, BRANCHES } from "@/lib/repo";
import { fetchJSON } from "@/lib/fetchJSON";
import { isExpectedEgxTradeDate } from "@/lib/marketDate";

type Pick = { s?: string; n?: string; pr?: string; p?: number; sc?: number };
type Picks = { t?: number; trade_date?: string; buys?: Pick[]; sells?: Pick[] };

const MD = (t: string) => t.split("\n").map((line, i) => ({
  line: line.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,3} (.+)$/, "$1"), i
}));

export default function AiSummaryCard() {
  const [text, setText] = useState("");
  const [state, setState] = useState("");

  const run = async () => {
    setState("جارٍ إعداد ملخص اليوم…");
    try {
      const picks = await fetchJSON<Picks>(RAW(BRANCHES.picks, "picks.json"));
      if (!picks || !picks.t || !isExpectedEgxTradeDate(picks.trade_date) || Date.now() - picks.t > 2 * 60 * 60 * 1000) {
        throw new Error("التوصيات غير متاحة أو أقدم من ساعتين؛ لن نلخص بيانات قديمة.");
      }
      const lite = (x: Pick) => ({ symbol: x.s, name: x.n, recommendation: x.pr, price: x.p, score: x.sc });
      const prompt = "اكتب ملخصًا موجزًا (150 كلمة كحد أقصى) لفرص اليوم في البورصة المصرية. اذكر أقوى فرصتي شراء والسبب، وأهم تحذير، ونصيحة لإدارة المخاطر. لا تخترع بيانات غير موجودة، وإذا كانت البيانات ناقصة فاذكر ذلك. اختم بأن هذا ليس نصيحة استثمارية.\nفرص الشراء:\n" +
        JSON.stringify((picks.buys || []).slice(0, 8).map(lite), null, 2) +
        "\nتحذيرات البيع:\n" + JSON.stringify((picks.sells || []).slice(0, 5).map(lite), null, 2);
      const result = await callAI(
        "أنت محلل أسهم متخصص في البورصة المصرية. لا تقدم إلا تحليلًا للأسهم المتوافقة مع الشريعة الواردة في البيانات، ولا تفترض أن السعر لحظي ما لم يثبت ذلك.",
        prompt
      );
      setText(result);
      setState("");
    } catch (error: any) {
      setState("⚠️ " + (error?.message || "تعذر إعداد الملخص"));
    }
  };

  return (
    <div className="card">
      <div className="row-between">
        <h3>🤖 ملخص فرص اليوم بالذكاء الاصطناعي</h3>
        <button className="btn primary mini" onClick={run} disabled={state.startsWith("جار")}>
          {state.startsWith("جار") ? "⏳…" : "✍️ اكتب الملخص"}
        </button>
      </div>
      {state && !state.startsWith("جار") && <p className="small" style={{ color: "var(--amber)", marginTop: 8 }}>{state}</p>}
      {text && <p className="small" style={{ lineHeight: 1.9, marginTop: 10 }}>{MD(text).map(x => <span key={x.i}>{x.line}<br /></span>)}</p>}
    </div>
  );
}
