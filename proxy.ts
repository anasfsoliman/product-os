import { NextRequest, NextResponse } from "next/server";
export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const demo = path === "/demo" || path.startsWith("/demo/");
  if (path.startsWith("/api/") && (req.cookies.get("product-os-demo")?.value === "1" || req.headers.get("x-product-os-mode") === "demo"))
    return NextResponse.json({error:"demo_access_denied"},{status:403});
  const response = NextResponse.next();
  if (demo) {
    response.cookies.set("product-os-demo","1",{httpOnly:true,sameSite:"strict",secure:req.nextUrl.protocol==="https:",path:"/"});
    response.headers.set("Content-Security-Policy","default-src 'self'; connect-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'");
    response.headers.set("Cache-Control","private, no-store");
  }
  if (path === "/sign-in") response.cookies.delete("product-os-demo");
  return response;
}
export const config = {matcher:["/demo/:path*","/api/:path*","/sign-in"]};
