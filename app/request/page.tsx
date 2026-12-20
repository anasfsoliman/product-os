import type { Metadata } from "next";
import RequestForm from "@/components/request-form";
export const metadata: Metadata = {
  title: "Submit a request · Product OS",
  robots: { index: false, follow: false },
};
export default function RequestPage() {
  return (
    <main>
      <RequestForm />
    </main>
  );
}
