import "server-only";
import { headers } from "next/headers";
import { isPhoneUA } from "@/lib/device";

/** 지금 요청이 휴대폰에서 왔는지(User-Agent) */
export async function isPhone(): Promise<boolean> {
  return isPhoneUA((await headers()).get("user-agent"));
}
