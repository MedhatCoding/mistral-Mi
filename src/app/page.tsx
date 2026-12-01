import { redirect } from "next/navigation";

export const metadata = {
  title: "mistral-Mi — محلل البورصة المصرية بالذكاء الاصطناعي",
};

export default function Page() {
  redirect("/modern");
}
