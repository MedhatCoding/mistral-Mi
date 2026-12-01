/* مزامنة شخصية لمالك واحد فقط.
   لا نفعّل القراءة أو الكتابة قبل إعداد مصادقة موثوقة وسياسة ملكية للبيانات.
   لا تستخدم endpoint عامًا لقراءة ملف محفظة مشترك. */
const disabled = () => Response.json(
  { error: "المزامنة الشخصية غير مفعلة بعد. بياناتك المحلية آمنة ولا يتم رفعها تلقائيًا." },
  { status: 503, headers: { "Cache-Control": "no-store" } }
);

export async function GET() { return disabled(); }
export async function POST() { return disabled(); }
