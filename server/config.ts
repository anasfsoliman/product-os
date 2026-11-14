export function privateMode() {
  return process.env.PRODUCT_OS_MODE === "private" || !!process.env.VERCEL;
}
export function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("configuration_missing");
  return value;
}
export function origin() {
  const url = new URL(env("APP_ORIGIN"));
  if (
    url.protocol !== "https:" &&
    !(
      process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    )
  )
    throw Error("https_required");
  return url.origin;
}
export function allowedEmail(email: string) {
  return (process.env.ALLOWED_EMAILS || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}
export function providerApproved(provider: string) {
  return (process.env.APPROVED_CONNECTORS || "")
    .split(",")
    .map((x) => x.trim())
    .includes(provider);
}
