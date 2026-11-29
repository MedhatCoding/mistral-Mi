/* المزامنة السحابية متوقفة مؤقتًا حتى إضافة مصادقة حقيقية وربط كل نسخة بحساب مالكها.
   لا نسمح بقراءة أو استبدال ملف مشترك مجهول الهوية. */
const disabled = () => Response.json(
  { error: "المزامنة السحابية متوقفة مؤقتًا لحماية بياناتك حتى تفعيل تسجيل دخول آمن." },
  { status: 503, headers: { "Cache-Control": "no-store" } }
);
export async function GET() { return disabled(); }
export async function POST() { return disabled(); }
