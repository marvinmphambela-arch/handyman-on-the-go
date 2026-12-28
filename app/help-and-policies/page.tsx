import { permanentRedirect } from "next/navigation";

export default function HelpAndPoliciesRedirect() {
  permanentRedirect("/policies");
}
