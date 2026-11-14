import ProductOS from "@/components/product-os";
import { DemoNetworkAudit } from "@/components/demo-audit";
export const dynamic = "force-static";
export default function DemoPage() {
  return <><DemoNetworkAudit /><ProductOS demoMode /></>;
}
