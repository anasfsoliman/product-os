import ProductOS from "@/components/product-os";
import { privateMode } from "@/server/config";
import { session } from "@/server/auth";
import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (!privateMode()) return <ProductOS />;
  let user;
  try {
    user = await session();
  } catch {
    return (
      <main className="sign-in panel">
        <h1>Private workspace unavailable</h1>
        <p>
          Configure the database and authentication before opening this
          deployment. No demo or company data is exposed.
        </p>
        <a className="btn" href="/sign-in">
          Sign in
        </a>
      </main>
    );
  }
  if (!user) redirect("/sign-in");
  return <ProductOS serverMode />;
}
